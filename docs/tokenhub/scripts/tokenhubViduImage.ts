type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset =
  | { mediaType: "image"; type: "url"; url: string; mimeType?: string; name?: string }
  | { mediaType: "image"; type: "base64"; data: string; mimeType: string; name?: string }
  | { mediaType: "image"; type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type ImageRequest = {
  model: string;
  prompt: string;
  images?: MediaInput[];
  mask?: MediaInput;
  n?: number;
  ratio?: string;
  size?: string;
  quality?: string;
  outputFormat?: string;
  other?: Record<string, unknown>;
};

type ProviderTaskValue = null | boolean | number | string | ProviderTaskValue[] | { [key: string]: ProviderTaskValue };
type ProviderTaskData = { [key: string]: ProviderTaskValue };

type ProviderToolkit = {
  fetch: typeof fetch;
  errorMessage(value: unknown): string;
};

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: ProviderTaskData) => Promise<void>;
  tool: ProviderToolkit;
};

const BASE = "https://tokenhub.tencentmaas.com/v1/wand/vidu-image";
const GENERATION_URL = BASE + "/generation";
const TASK_URL_PREFIX = BASE + "/tasks/";

const MODEL_IDS: string[] = ["vidu-image-q2"];
const RATIOS: string[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9", "auto"];
const RESOLUTIONS: string[] = ["1080p", "2K", "4K"];

const MAX_PROMPT_LENGTH = 2000;
const MAX_REFERENCE_IMAGES = 7;
const MAX_URL_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_REFERENCE_TOTAL_BYTES = 15 * 1024 * 1024;
const MAX_BODY_BYTES = 20 * 1024 * 1024;

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  webp: "image/webp",
};

const SUBMIT_TIMEOUT_MS = 120000;
const POLL_REQUEST_TIMEOUT_MS = 60000;
const POLL_INTERVAL_MS = 3000;
const TOTAL_WAIT_MS = 600000;

function requireApiKey(context: Context): string {
  const apiKey = typeof context.config?.apiKey === "string" ? context.config.apiKey.trim() : "";
  if (!apiKey) throw new Error("请在供应商设置中填写腾讯云 TokenHub 的 API Key");
  return apiKey;
}

function abortReason(signal: AbortSignal): Error {
  const reason = (signal as AbortSignal & { reason?: unknown }).reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === "string" && reason) return new Error(reason);
  return new Error("请求已取消");
}

function combineSignal(outer: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return outer ? AbortSignal.any([outer, timeoutSignal]) : timeoutSignal;
}

function toFetchError(err: unknown, action: string, signal?: AbortSignal): Error {
  if (signal?.aborted) return abortReason(signal);
  if (err && typeof err === "object") {
    const info = err as { name?: string; message?: string };
    if (info.name === "TimeoutError") return new Error(action + "超时，请稍后重试");
    if (info.name === "AbortError") return new Error(action + "已取消");
    if (typeof info.message === "string" && info.message.trim()) return new Error(action + "失败：" + info.message.trim());
  }
  return new Error(action + "失败：" + String(err));
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>(function (resolve, reject) {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    const timer = setTimeout(function () {
      cleanup();
      resolve();
    }, ms);
    function onAbort() {
      cleanup();
      reject(abortReason(signal));
    }
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function readJsonBody(response: Response): Promise<{ text: string; json: unknown }> {
  let text = "";
  try {
    text = await response.text();
  } catch (err) {
    text = "";
  }
  if (!text) return { text: "", json: undefined };
  try {
    return { text: text, json: JSON.parse(text) };
  } catch (err) {
    return { text: text, json: undefined };
  }
}

function previewText(text: string): string {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed) return "空";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
}

function describeError(tool: ProviderToolkit, value: unknown): string {
  if (typeof value === "string") return value.trim().slice(0, 400);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const errorField = obj.error;
    if (typeof errorField === "string" && errorField.trim()) return errorField.trim().slice(0, 400);
    if (errorField && typeof errorField === "object") {
      const inner = errorField as Record<string, unknown>;
      if (typeof inner.message === "string" && inner.message.trim()) return inner.message.trim().slice(0, 400);
      if (typeof inner.code === "string" && inner.code.trim()) return inner.code.trim().slice(0, 400);
    }
    const keys = ["ErrMsg", "message", "msg", "error_message", "detail", "code"];
    for (const key of keys) {
      const v = obj[key];
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 400);
    }
  }
  try {
    const msg = tool.errorMessage(value);
    if (typeof msg === "string" && msg.trim()) return msg.trim().slice(0, 400);
  } catch (err) {
    // 忽略供应商错误正文解析失败
  }
  return "";
}

function normalizeImageMime(mime: string | undefined): string {
  const raw = typeof mime === "string" ? mime.trim().toLowerCase() : "";
  let normalized = raw;
  if (normalized === "image/jpg" || normalized === "image/pjpeg") normalized = "image/jpeg";
  if (normalized === "image/x-png") normalized = "image/png";
  if (!MIME_BY_FORMAT[normalized.replace(/^image\//, "")]) {
    throw new Error("参考图仅支持 png/jpeg/jpg/webp 格式，当前为：" + (raw || "未知"));
  }
  return normalized;
}

function base64ByteLength(data: string): number {
  let padding = 0;
  if (data.endsWith("==")) padding = 2;
  else if (data.endsWith("=")) padding = 1;
  return Math.floor((data.length * 3) / 4) - padding;
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

// 返回 { value, bytes, encodedBytes }，bytes 为解码后字节数，encodedBytes 为 data URI 字符数。
function convertImage(input: MediaInput, index: number): { value: string; bytes: number; encodedBytes: number } {
  if (!input || typeof input !== "object") throw new Error("第 " + index + " 张参考图格式不正确");
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url) throw new Error("第 " + index + " 张参考图地址为空");
    if (/^data:/i.test(url)) {
      const match = /^data:([^;,]+)((?:;[^,]*)?),([\s\S]*)$/i.exec(url);
      if (!match) throw new Error("第 " + index + " 张参考图的 Base64 图片地址格式不正确");
      const mime = normalizeImageMime(match[1]);
      const payload = match[3].replace(/\s+/g, "");
      if (!payload) throw new Error("第 " + index + " 张参考图内容为空");
      if (!BASE64_PATTERN.test(payload)) throw new Error("第 " + index + " 张参考图的 Base64 数据无效");
      const bytes = base64ByteLength(payload);
      if (bytes > MAX_URL_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 50MB 大小限制");
      const value = "data:" + mime + ";base64," + payload;
      return { value: value, bytes: bytes, encodedBytes: value.length };
    }
    if (!URL.canParse(url)) throw new Error("第 " + index + " 张参考图地址无效");
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("第 " + index + " 张参考图仅支持 HTTP(S) 链接或 Base64 图片");
    }
    return { value: url, bytes: 0, encodedBytes: 0 };
  }
  if (input.type === "base64") {
    const mime = normalizeImageMime(input.mimeType);
    let data = typeof input.data === "string" ? input.data.trim() : "";
    if (/^data:/i.test(data)) {
      const comma = data.indexOf(",");
      if (comma < 0) throw new Error("第 " + index + " 张参考图的 Base64 数据格式不正确");
      data = data.slice(comma + 1);
    }
    data = data.replace(/\s+/g, "");
    if (!data) throw new Error("第 " + index + " 张参考图内容为空");
    if (!BASE64_PATTERN.test(data)) throw new Error("第 " + index + " 张参考图的 Base64 数据无效");
    const bytes = base64ByteLength(data);
    if (bytes > MAX_URL_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 50MB 大小限制");
    const value = "data:" + mime + ";base64," + data;
    return { value: value, bytes: bytes, encodedBytes: value.length };
  }
  if (input.type === "binary") {
    const mime = normalizeImageMime(input.mimeType);
    const rawBytes = input.data;
    if (!(rawBytes instanceof Uint8Array)) throw new Error("第 " + index + " 张参考图的二进制数据无效");
    if (rawBytes.byteLength === 0) throw new Error("第 " + index + " 张参考图内容为空");
    if (rawBytes.byteLength > MAX_URL_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 50MB 大小限制");
    const value = "data:" + mime + ";base64," + Buffer.from(rawBytes).toString("base64");
    return { value: value, bytes: rawBytes.byteLength, encodedBytes: value.length };
  }
  throw new Error("第 " + index + " 张参考图类型不受支持");
}

function resolveResolution(value: unknown): string {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!raw) return "1080p";
  const match = RESOLUTIONS.find(function (item) { return item.toLowerCase() === raw; });
  if (!match) throw new Error("不支持的分辨率：" + String(value) + "，可选：" + RESOLUTIONS.join(" / "));
  return match;
}

function resolveAspectRatio(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "16:9";
  if (!RATIOS.includes(raw)) throw new Error("不支持的宽高比：" + raw + "，可选：" + RATIOS.join("、"));
  return raw;
}

function parseSeed(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const seed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
    throw new Error("随机种子（seed）须为 0 到 4294967295 的整数");
  }
  return seed > 0 ? seed : undefined;
}

function validateUrl(url: string, index: number): void {
  if (!URL.canParse(url)) throw new Error("返回的第 " + index + " 张图片地址格式不正确");
  const protocol = new URL(url).protocol;
  if (protocol !== "https:" && protocol !== "http:") {
    throw new Error("返回的第 " + index + " 张图片地址不是 HTTP(S) 地址");
  }
}

function extractAssets(body: unknown): MediaAsset[] {
  if (!body || typeof body !== "object") throw new Error("任务已完成，但返回内容格式不正确");
  const obj = body as Record<string, unknown>;
  const creations = obj.creations;
  if (!Array.isArray(creations)) throw new Error("任务已完成，但返回结果中没有 creations 列表");
  const assets: MediaAsset[] = [];
  for (const item of creations) {
    if (!item || typeof item !== "object") continue;
    const rawUrl = (item as Record<string, unknown>).url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    validateUrl(url, assets.length + 1);
    assets.push({ mediaType: "image", type: "url", url: url });
  }
  if (assets.length === 0) throw new Error("任务已完成，但没有返回可用的图片地址");
  return assets;
}

async function pollTask(tool: ProviderToolkit, outerSignal: AbortSignal | undefined, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const startedAt = Date.now();
  const deadlineController = new AbortController();
  const deadlineTimer = setTimeout(function () {
    deadlineController.abort(new Error("等待图片生成超时，任务可能仍在处理中"));
  }, TOTAL_WAIT_MS);
  const combined = outerSignal ? AbortSignal.any([outerSignal, deadlineController.signal]) : deadlineController.signal;
  try {
    while (true) {
      if (combined.aborted) throw abortReason(combined);
      let response: Response;
      try {
        response = await tool.fetch(TASK_URL_PREFIX + encodeURIComponent(taskId), {
          method: "GET",
          headers: { Authorization: "Bearer " + apiKey },
          signal: combineSignal(combined, POLL_REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        throw toFetchError(err, "查询图片生成任务", combined);
      }
      const body = await readJsonBody(response);
      if (!response.ok) {
        const detail = describeError(tool, body.json !== undefined ? body.json : body.text);
        throw new Error("查询图片生成任务失败（HTTP " + response.status + "）：" + (detail || previewText(body.text)));
      }
      if (body.json === undefined || typeof body.json !== "object") {
        throw new Error("查询任务返回内容格式不正确：" + previewText(body.text));
      }
      const json = body.json as Record<string, unknown>;
      const state = typeof json.state === "string" ? json.state.trim().toLowerCase() : "";
      if (state === "success" || state === "succeeded") return extractAssets(json);
      if (state === "failed" || state === "cancelled" || state === "canceled") {
        const reason = describeError(tool, json);
        throw Object.assign(new Error(reason ? "图片生成失败：" + reason : "图片生成失败"), { code: "MEDIA_TASK_FAILED" });
      }
      if (state !== "created" && state !== "queueing" && state !== "processing") {
        const detail = describeError(tool, json);
        if (detail) throw new Error("查询图片生成任务失败：" + detail);
        throw new Error("查询任务返回了未知状态：" + (state || "空") + "，返回内容：" + previewText(body.text));
      }
      const remaining = TOTAL_WAIT_MS - (Date.now() - startedAt);
      if (remaining <= 0) throw new Error("等待图片生成超时，任务可能仍在处理中");
      await sleep(Math.min(POLL_INTERVAL_MS, remaining), combined);
    }
  } finally {
    clearTimeout(deadlineTimer);
  }
}

export default {
  id: "tokenhubViduImage",
  label: "腾讯云 TokenHub Vidu 生图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · Vidu 生图

生数科技 Vidu 图片生成模型，通过腾讯云 TokenHub 异步接口调用：先提交任务，再每 3 秒轮询任务结果。

## 支持模型
- \`vidu-image-q2\`：Vidu-Image-q2，参考生图 / 文生图 / 图片编辑，提示词上限 2000 字符，支持 0~7 张参考图，分辨率 1080p / 2K / 4K，画面比例 16:9、9:16、1:1、4:3、3:4、3:2、2:3、21:9（接口另支持 auto）。

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏，并在控制台开启对应模型的后付费。

## 尺寸与比例
- 分辨率：节点可选 1080p / 2K / 4K，默认 1080p。
- 比例：节点可选 16:9 / 9:16 / 1:1 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9；接口的 auto（与首张参考图比例一致）可通过接口参数传入。

## 扩展参数
- 随机种子（seed）：不传或 0 时使用随机数。

## 参考图片
- 0~7 张，支持 png/jpeg/jpg/webp，像素 ≥ 128×128，宽高比需小于 1:4 或 4:1。
- 公网 HTTP(S) URL 单张 ≤ 50MB；Base64 或二进制图片转换为 data URI 传入，所有 Base64 图片解码后总大小 ≤ 15MB，编码后总大小 ≤ 20MB。
- 参考图数量为 0 时为文生图，传入参考图即为参考生图或图片编辑。

## 耗时与输出
异步提交后轮询，通常数秒至数十秒完成，最长等待约 10 分钟；返回的图片地址为临时签名地址（12 小时内有效），由平台转存为工作区文件。`,
  rules: [
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off" },
      validate: [{ required: true, message: "请填写腾讯云 TokenHub 的 API Key", trigger: "blur" }],
    },
  ],
  models: [
    {
      id: "vidu-image-q2",
      label: "Vidu-Image-q2",
      type: "image",
      imageSizes: ["1080p", "2K", "4K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "inputNumber",
          field: "seed",
          title: "随机种子（0 为随机）",
          value: 0,
          props: { min: 0, max: 4294967295, step: 1, precision: 0 },
        },
      ],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const model = typeof request.model === "string" ? request.model.trim() : "";
    if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请填写提示词");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error("提示词不能超过 2000 个字符");
    if (request.n !== undefined && request.n !== null && request.n !== 1) {
      throw new Error("该接口每次只能生成 1 张图片，不支持生成数量 " + String(request.n));
    }
    if (request.mask !== undefined && request.mask !== null) throw new Error("该接口不支持蒙版输入");
    if (request.quality !== undefined && request.quality !== null && String(request.quality).trim() !== "") {
      throw new Error("该接口不支持画质档位（quality）参数");
    }
    if (request.outputFormat !== undefined && request.outputFormat !== null && String(request.outputFormat).trim() !== "") {
      throw new Error("该接口不支持输出格式参数");
    }
    const other = request.other && typeof request.other === "object" ? request.other : {};
    for (const key of Object.keys(other)) {
      if (key !== "seed") throw new Error("存在不支持的扩展参数：" + key);
    }
    if (request.images !== undefined && request.images !== null && !Array.isArray(request.images)) {
      throw new Error("参考图参数格式不正确");
    }
    const images: MediaInput[] = Array.isArray(request.images) ? request.images : [];
    if (images.length > MAX_REFERENCE_IMAGES) {
      throw new Error("该模型最多支持 " + MAX_REFERENCE_IMAGES + " 张参考图，当前为 " + images.length + " 张");
    }
    let base64Bytes = 0;
    let encodedBytes = 0;
    const imageUrls = images.map(function (item, index) {
      const converted = convertImage(item, index + 1);
      base64Bytes += converted.bytes;
      encodedBytes += converted.encodedBytes;
      return converted.value;
    });
    if (base64Bytes > MAX_REFERENCE_TOTAL_BYTES) {
      throw new Error("Base64 参考图解码后总大小超过 15MB 限制，请压缩图片或减少数量");
    }
    if (encodedBytes > MAX_BODY_BYTES) {
      throw new Error("参考图编码后总大小超过 20MB 请求体限制，请压缩图片或减少数量");
    }
    const aspectRatio = resolveAspectRatio(request.ratio);
    const resolution = resolveResolution(request.size);
    const seed = parseSeed(other.seed);
    const payload: Record<string, unknown> = {
      model: model,
      prompt: prompt,
      aspect_ratio: aspectRatio,
      resolution: resolution,
    };
    if (imageUrls.length > 0) payload.images = imageUrls;
    if (seed !== undefined) payload.seed = seed;
    let response: Response;
    try {
      response = await this.tool.fetch(GENERATION_URL, {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: combineSignal(this.signal, SUBMIT_TIMEOUT_MS),
      });
    } catch (err) {
      throw toFetchError(err, "提交图片生成任务", this.signal);
    }
    const body = await readJsonBody(response);
    if (!response.ok) {
      const detail = describeError(this.tool, body.json !== undefined ? body.json : body.text);
      throw new Error("提交图片生成任务失败（HTTP " + response.status + "）：" + (detail || previewText(body.text)));
    }
    if (body.json === undefined || typeof body.json !== "object") {
      throw new Error("提交成功但返回内容格式不正确：" + previewText(body.text));
    }
    const json = body.json as Record<string, unknown>;
    const rawTaskId = json.task_id;
    const taskId = typeof rawTaskId === "string" ? rawTaskId.trim() : typeof rawTaskId === "number" ? String(rawTaskId) : "";
    if (!taskId) {
      const detail = describeError(this.tool, json);
      const hasError = json.error !== undefined && json.error !== null
        || typeof json.ErrMsg === "string" && json.ErrMsg.trim() !== ""
        || typeof json.code === "string" && json.code.trim() !== ""
        || typeof json.code === "number" && json.code !== 0;
      if (hasError || detail) throw new Error("提交图片生成任务失败：" + (detail || previewText(body.text)));
      throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(body.text));
    }
    this.signal?.throwIfAborted();
    await this.saveTaskData?.({ taskId: taskId, model: model });
    return pollTask(this.tool, this.signal, apiKey, taskId);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    if (!data || typeof data !== "object") throw new Error("恢复任务的数据无效");
    const record = data as Record<string, ProviderTaskValue>;
    const rawTaskId = record.taskId;
    const taskId = typeof rawTaskId === "string" ? rawTaskId.trim() : "";
    if (!taskId) throw new Error("恢复任务的数据缺少任务 ID");
    const rawModel = record.model;
    if (rawModel !== undefined && rawModel !== null) {
      if (typeof rawModel !== "string" || !MODEL_IDS.includes(rawModel.trim())) {
        throw new Error("恢复任务的数据包含不支持的模型");
      }
    }
    return pollTask(this.tool, this.signal, apiKey, taskId);
  },
};
