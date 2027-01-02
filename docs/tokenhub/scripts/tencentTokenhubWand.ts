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

const GENERATION_URL = "https://tokenhub.tencentmaas.com/v1/wand/vega-images/generations";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/vega-images/tasks/";

const MODEL_IDS: string[] = [
  "wand-vega-image-lite",
  "wand-vega-image-flash",
  "wand-vega-image-pro",
  "wand-vega-image-1.5-pro",
];

const RATIOS: string[] = ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"];
const TIERS: string[] = ["1K", "2K", "4K"];

const SIZE_PRESETS: Record<string, Record<string, string[]>> = {
  "1:1": { "1K": ["1024x1024", "1080x1080"], "2K": ["2048x2048", "2160x2160"], "4K": ["4096x4096"] },
  "2:3": { "1K": ["1024x1536", "1080x1620"], "2K": ["1440x2160"], "4K": ["3328x4992"] },
  "3:2": { "1K": ["1536x1024", "1620x1080"], "2K": ["2160x1440"], "4K": ["4992x3328"] },
  "3:4": { "1K": ["1080x1440"], "2K": ["1440x1920", "2160x2880"], "4K": ["3584x4800"] },
  "4:3": { "1K": ["1440x1080"], "2K": ["1920x1440", "2880x2160"], "4K": ["4800x3584"] },
  "9:16": { "1K": ["720x1280", "1080x1920"], "2K": ["1440x2560"], "4K": ["2160x3840"] },
  "16:9": { "1K": ["1280x720", "1920x1080"], "2K": ["2560x1440"], "4K": ["3840x2160"] },
  "21:9": { "1K": ["1512x648"], "2K": ["2520x1080"], "4K": ["5040x2160"] },
};

const OUTPUT_FORMATS: Record<string, string> = {
  png: "png",
  jpeg: "jpeg",
  jpg: "jpeg",
  webp: "webp",
  avif: "avif",
};

const MAX_PROMPT_LENGTH = 32000;
const MAX_REFERENCE_IMAGES = 10;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const SUBMIT_TIMEOUT_MS = 120000;
const POLL_REQUEST_TIMEOUT_MS = 60000;
const POLL_INTERVAL_MS = 4000;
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
    const keys = ["message", "msg", "error_message", "detail"];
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
  const normalized = typeof mime === "string" ? mime.trim().toLowerCase() : "";
  if (normalized === "image/png") return "image/png";
  if (normalized === "image/jpeg" || normalized === "image/jpg" || normalized === "image/pjpeg") return "image/jpeg";
  throw new Error("参考图仅支持 png 或 jpeg 格式，当前为：" + (normalized || "未知"));
}

function base64ByteLength(data: string): number {
  let padding = 0;
  if (data.endsWith("==")) padding = 2;
  else if (data.endsWith("=")) padding = 1;
  return Math.floor((data.length * 3) / 4) - padding;
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function toReferenceImageUrl(input: MediaInput, index: number): string {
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
      if (base64ByteLength(payload) > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 20MB 大小限制");
      return "data:" + mime + ";base64," + payload;
    }
    if (!URL.canParse(url)) throw new Error("第 " + index + " 张参考图地址无效");
    const protocol = new URL(url).protocol;
    if (protocol !== "http:" && protocol !== "https:") {
      throw new Error("第 " + index + " 张参考图仅支持 HTTP(S) 链接或 Base64 图片");
    }
    return url;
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
    if (base64ByteLength(data) > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 20MB 大小限制");
    return "data:" + mime + ";base64," + data;
  }
  if (input.type === "binary") {
    const mime = normalizeImageMime(input.mimeType);
    const bytes = input.data;
    if (!(bytes instanceof Uint8Array)) throw new Error("第 " + index + " 张参考图的二进制数据无效");
    if (bytes.byteLength === 0) throw new Error("第 " + index + " 张参考图内容为空");
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 20MB 大小限制");
    return "data:" + mime + ";base64," + Buffer.from(bytes).toString("base64");
  }
  throw new Error("第 " + index + " 张参考图类型不受支持");
}

function resolveSize(ratioValue: string | undefined, sizeValue: string | undefined): string | undefined {
  const ratio = typeof ratioValue === "string" ? ratioValue.trim() : "";
  const rawSize = typeof sizeValue === "string" ? sizeValue.trim() : "";
  if (ratio && !RATIOS.includes(ratio)) {
    throw new Error("不支持的宽高比：" + ratio + "，可选：" + RATIOS.join("、"));
  }
  if (!rawSize) {
    if (!ratio) return undefined;
    return SIZE_PRESETS[ratio]["1K"][0];
  }
  const tier = rawSize.toUpperCase();
  if (TIERS.includes(tier)) {
    const targetRatio = ratio || "1:1";
    return SIZE_PRESETS[targetRatio][tier][0];
  }
  const sizeMatch = /^(\d{2,5})[xX×](\d{2,5})$/.exec(rawSize);
  if (sizeMatch) {
    const pixelSize = Number(sizeMatch[1]) + "x" + Number(sizeMatch[2]);
    let matchedRatio = "";
    for (const r of RATIOS) {
      for (const t of TIERS) {
        if (SIZE_PRESETS[r][t].includes(pixelSize)) {
          matchedRatio = r;
          break;
        }
      }
      if (matchedRatio) break;
    }
    if (!matchedRatio) throw new Error("不支持的尺寸：" + pixelSize + "，请选择该模型的预设尺寸");
    if (ratio && ratio !== matchedRatio) throw new Error("尺寸 " + pixelSize + " 与所选宽高比 " + ratio + " 不匹配");
    return pixelSize;
  }
  throw new Error("不支持的尺寸：" + rawSize + "，可选 1K / 2K / 4K 或预设像素尺寸（如 1024x1024）");
}

function resolveOutputFormat(value: string | undefined): string | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = String(value).trim().toLowerCase();
  if (!raw) return undefined;
  const mapped = OUTPUT_FORMATS[raw];
  if (!mapped) throw new Error("输出格式仅支持 png、jpeg、webp、avif，当前为：" + raw);
  return mapped;
}

function extractImageAssets(body: unknown): MediaAsset[] {
  const obj = body as Record<string, unknown>;
  const data = obj.data;
  if (!Array.isArray(data)) throw new Error("任务已完成，但返回结果中没有 data 列表");
  const assets: MediaAsset[] = [];
  for (let i = 0; i < data.length; i += 1) {
    const item = data[i];
    if (!item || typeof item !== "object") continue;
    const rawUrl = (item as Record<string, unknown>).url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    if (!URL.canParse(url)) throw new Error("返回的第 " + (i + 1) + " 张图片地址格式不正确");
    const protocol = new URL(url).protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      throw new Error("返回的第 " + (i + 1) + " 张图片地址不是 HTTP(S) 地址");
    }
    assets.push({ mediaType: "image", type: "url", url: url });
  }
  if (assets.length === 0) throw new Error("任务已完成，但没有返回可用的图片地址");
  return assets;
}

async function waitForTaskResult(
  tool: ProviderToolkit,
  outerSignal: AbortSignal | undefined,
  apiKey: string,
  taskId: string,
): Promise<MediaAsset[]> {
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
      const json = body.json;
      if (!json || typeof json !== "object") {
        throw new Error("查询任务返回内容格式不正确：" + previewText(body.text));
      }
      const rawStatus = (json as Record<string, unknown>).status;
      const status = typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "";
      if (status === "queued" || status === "in_progress") {
        // 任务仍在排队或处理中
      } else if (status === "completed") {
        return extractImageAssets(json);
      } else if (status === "failed" || status === "cancelled" || status === "incomplete") {
        const reason = describeError(tool, json);
        let label = "图片生成失败";
        if (status === "cancelled") label = "图片生成任务已被取消";
        else if (status === "incomplete") label = "图片生成任务未完成（可能达到 token 上限）";
        throw Object.assign(new Error(reason ? label + "：" + reason : label), { code: "MEDIA_TASK_FAILED" });
      } else {
        throw new Error("查询任务返回了未知状态：" + (status || "空") + "，返回内容：" + previewText(body.text));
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
  id: "tencentTokenhubWand",
  label: "腾讯云 TokenHub WAND 生图",
  version: "2.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · WAND-Vega 生图

腾讯云大模型服务平台 TokenHub 的 WAND 生图接口（广州地域 \`https://tokenhub.tencentmaas.com\`），异步提交任务后轮询结果。

## 支持模型
- \`wand-vega-image-lite\`：WAND-Vega-Image-1.0-Lite
- \`wand-vega-image-flash\`：WAND-Vega-Image-1.0-Flash
- \`wand-vega-image-pro\`：WAND-Vega-Image-1.0-Pro
- \`wand-vega-image-1.5-pro\`：WAND-Vega-Image-1.5-Pro

四个模型均支持文生图与参考生图：最多 10 张参考图（png/jpeg，单张不超过 20MB），提示词不超过 32000 字符。

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏。

## 尺寸与比例
- 分辨率档位：1K / 2K / 4K；宽高比：1:1、2:3、3:2、3:4、4:3、9:16、16:9、21:9。
- 接口的 \`size\` 需要具体像素（如 1024x1024），本适配器按腾讯云 WAND 文档的「预设尺寸列表」为每个比例档位选择该档首个预设值，例如 1K 16:9 → 1280x720、2K 16:9 → 2560x1440、4K 16:9 → 3840x2160。
- 也可直接填写预设像素尺寸（如 1080x1920），系统会校验其与所选比例是否一致。

## 参考图片
- 公网 HTTP(S) 图片链接会原样作为 \`image_url\` 传入。
- Toonflow 传入 Base64 或二进制图片时，适配器会转换成 \`data:image/png;base64,...\` 或 \`data:image/jpeg;base64,...\` 后传入 \`image_url\`。腾讯云文档未单独说明 WAND 是否接受 data URI，若平台拒绝请改用图片链接。

## 输出格式
可通过输出格式参数指定 png / jpeg / webp / avif。

## 计价与耗时
按 token 计费。提交后每 4 秒查询一次任务状态，最长等待约 10 分钟；返回的图片地址为临时签名地址，请及时使用或转存。`,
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
      "id": "wand-vega-image-lite",
      "label": "WAND-Vega-Image-1.0-Lite",
      "type": "image",
      "imageSizes": [
        "1K",
        "2K",
        "4K"
      ],
      "imageRatios": [
        "1:1",
        "2:3",
        "3:2",
        "3:4",
        "4:3",
        "9:16",
        "16:9",
        "21:9"
      ],
      "mode": [
        "text",
        "singleImage",
        "multiReference"
      ]
    },
    {
      "id": "wand-vega-image-flash",
      "label": "WAND-Vega-Image-1.0-Flash",
      "type": "image",
      "imageSizes": [
        "1K",
        "2K",
        "4K"
      ],
      "imageRatios": [
        "1:1",
        "2:3",
        "3:2",
        "3:4",
        "4:3",
        "9:16",
        "16:9",
        "21:9"
      ],
      "mode": [
        "text",
        "singleImage",
        "multiReference"
      ]
    },
    {
      "id": "wand-vega-image-pro",
      "label": "WAND-Vega-Image-1.0-Pro",
      "type": "image",
      "imageSizes": [
        "1K",
        "2K",
        "4K"
      ],
      "imageRatios": [
        "1:1",
        "2:3",
        "3:2",
        "3:4",
        "4:3",
        "9:16",
        "16:9",
        "21:9"
      ],
      "mode": [
        "text",
        "singleImage",
        "multiReference"
      ]
    },
    {
      "id": "wand-vega-image-1.5-pro",
      "label": "WAND-Vega-Image-1.5-Pro",
      "type": "image",
      "imageSizes": [
        "1K",
        "2K",
        "4K"
      ],
      "imageRatios": [
        "1:1",
        "2:3",
        "3:2",
        "3:4",
        "4:3",
        "9:16",
        "16:9",
        "21:9"
      ],
      "mode": [
        "text",
        "singleImage",
        "multiReference"
      ]
    }
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const model = typeof request.model === "string" ? request.model.trim() : "";
    if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请填写提示词");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error("提示词不能超过 32000 个字符");
    if (request.n !== undefined && request.n !== null && request.n !== 1) {
      throw new Error("该接口每次只能生成 1 张图片，不支持生成数量 " + String(request.n));
    }
    if (request.mask !== undefined && request.mask !== null) throw new Error("该接口不支持蒙版输入");
    if (request.quality !== undefined && request.quality !== null && String(request.quality).trim() !== "") {
      throw new Error("该接口不支持画质档位（quality）参数");
    }
    if (request.other && Object.keys(request.other).length > 0) {
      throw new Error("存在不支持的扩展参数：" + Object.keys(request.other).join("、"));
    }
    if (request.images !== undefined && request.images !== null && !Array.isArray(request.images)) {
      throw new Error("参考图参数格式不正确");
    }
    const images: MediaInput[] = Array.isArray(request.images) ? request.images : [];
    if (images.length > MAX_REFERENCE_IMAGES) {
      throw new Error("最多支持 " + MAX_REFERENCE_IMAGES + " 张参考图，当前为 " + images.length + " 张");
    }
    const imageUrls = images.map(function (item, index) {
      return toReferenceImageUrl(item, index + 1);
    });
    const size = resolveSize(request.ratio, request.size);
    const outputFormat = resolveOutputFormat(request.outputFormat);

    const payload: Record<string, unknown> = { model: model, prompt: prompt };
    if (size) payload.size = size;
    if (outputFormat) payload.output_format = outputFormat;
    if (imageUrls.length > 0) {
      payload.input = [
        {
          content: imageUrls.map(function (url) {
            return { type: "input_image", image_url: url };
          }),
        },
      ];
    }

    let submitResponse: Response;
    try {
      submitResponse = await this.tool.fetch(GENERATION_URL, {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: combineSignal(this.signal, SUBMIT_TIMEOUT_MS),
      });
    } catch (err) {
      throw toFetchError(err, "提交图片生成任务", this.signal);
    }
    const submitBody = await readJsonBody(submitResponse);
    if (!submitResponse.ok) {
      const detail = describeError(this.tool, submitBody.json !== undefined ? submitBody.json : submitBody.text);
      throw new Error("提交图片生成任务失败（HTTP " + submitResponse.status + "）：" + (detail || previewText(submitBody.text)));
    }
    const rawTaskId = submitBody.json && typeof submitBody.json === "object"
      ? (submitBody.json as Record<string, unknown>).task_id
      : undefined;
    let taskId = "";
    if (typeof rawTaskId === "string") taskId = rawTaskId.trim();
    else if (typeof rawTaskId === "number") taskId = String(rawTaskId);
    if (!taskId) {
      throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(submitBody.text));
    }
    this.signal?.throwIfAborted();
    await this.saveTaskData?.({ taskId: taskId, model: model });
    return waitForTaskResult(this.tool, this.signal, apiKey, taskId);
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
    return waitForTaskResult(this.tool, this.signal, apiKey, taskId);
  },
};
