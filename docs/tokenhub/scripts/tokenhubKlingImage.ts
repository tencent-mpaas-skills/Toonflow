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

const BASE = "https://tokenhub.tencentmaas.com/v1/wand/kling-image";
const V3_URL = BASE + "/generation";
const V4_URL = BASE + "/image-generation";
const V4_LONG_URL = BASE + "/long-image-generation";
const TASK_URL_PREFIX = BASE + "/tasks/";

const MODEL_IDS: string[] = [
  "kling-image-v3",
  "kling-image-o1",
  "kling-image-v3-omni",
  "kling-image-v4",
  "kling-image-v4-long",
];
const V3_MODELS: string[] = ["kling-image-v3", "kling-image-o1", "kling-image-v3-omni"];
const V4_MODELS: string[] = ["kling-image-v4", "kling-image-v4-long"];

const RATIOS: string[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"];
const MAX_PROMPT_V3 = 2500;

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
};

const SUBMIT_TIMEOUT_MS = 120000;
const POLL_REQUEST_TIMEOUT_MS = 60000;
const POLL_INTERVAL_MS = 4000;
const TOTAL_WAIT_MS = 900000;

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
    const keys = ["message", "msg", "error_message", "detail", "task_status_msg"];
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
    throw new Error("参考图仅支持 jpg/jpeg/png 格式，当前为：" + (raw || "未知"));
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

// Kling 文档说明 Base64 无须添加 data:image/... 前缀，直接传 Base64 字符串。
function toKlingImageValue(input: MediaInput, index: number, maxBytes: number): string {
  if (!input || typeof input !== "object") throw new Error("第 " + index + " 张参考图格式不正确");
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url) throw new Error("第 " + index + " 张参考图地址为空");
    if (/^data:/i.test(url)) {
      const match = /^data:([^;,]+)((?:;[^,]*)?),([\s\S]*)$/i.exec(url);
      if (!match) throw new Error("第 " + index + " 张参考图的 Base64 图片地址格式不正确");
      normalizeImageMime(match[1]);
      const payload = match[3].replace(/\s+/g, "");
      if (!payload) throw new Error("第 " + index + " 张参考图内容为空");
      if (!BASE64_PATTERN.test(payload)) throw new Error("第 " + index + " 张参考图的 Base64 数据无效");
      if (base64ByteLength(payload) > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
      return payload;
    }
    if (!URL.canParse(url)) throw new Error("第 " + index + " 张参考图地址无效");
    const protocol = new URL(url).protocol;
    if (protocol !== "http:" && protocol !== "https:") {
      throw new Error("第 " + index + " 张参考图仅支持 HTTP(S) 链接或 Base64 图片");
    }
    return url;
  }
  if (input.type === "base64") {
    normalizeImageMime(input.mimeType);
    let data = typeof input.data === "string" ? input.data.trim() : "";
    if (/^data:/i.test(data)) {
      const comma = data.indexOf(",");
      if (comma < 0) throw new Error("第 " + index + " 张参考图的 Base64 数据格式不正确");
      data = data.slice(comma + 1);
    }
    data = data.replace(/\s+/g, "");
    if (!data) throw new Error("第 " + index + " 张参考图内容为空");
    if (!BASE64_PATTERN.test(data)) throw new Error("第 " + index + " 张参考图的 Base64 数据无效");
    if (base64ByteLength(data) > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
    return data;
  }
  if (input.type === "binary") {
    normalizeImageMime(input.mimeType);
    const bytes = input.data;
    if (!(bytes instanceof Uint8Array)) throw new Error("第 " + index + " 张参考图的二进制数据无效");
    if (bytes.byteLength === 0) throw new Error("第 " + index + " 张参考图内容为空");
    if (bytes.byteLength > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
    return Buffer.from(bytes).toString("base64");
  }
  throw new Error("第 " + index + " 张参考图类型不受支持");
}

function checkOtherKeys(other: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error("存在不支持的扩展参数：" + key);
  }
}

function checkCommonBase(request: ImageRequest): { prompt: string; other: Record<string, unknown>; images: MediaInput[] } {
  if (!request || typeof request !== "object") throw new Error("请求参数无效");
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写提示词");
  if (request.mask !== undefined && request.mask !== null) throw new Error("该接口不接受蒙版输入");
  if (request.quality !== undefined && request.quality !== null && String(request.quality).trim() !== "") {
    throw new Error("该接口不支持画质档位（quality）参数");
  }
  if (request.outputFormat !== undefined && request.outputFormat !== null && String(request.outputFormat).trim() !== "") {
    throw new Error("该接口不支持输出格式参数");
  }
  const other = request.other && typeof request.other === "object" ? request.other : {};
  if (request.images !== undefined && request.images !== null && !Array.isArray(request.images)) {
    throw new Error("参考图参数格式不正确");
  }
  const images: MediaInput[] = Array.isArray(request.images) ? request.images : [];
  return { prompt: prompt, other: other, images: images };
}

function resolveRatio(value: unknown, hasImages: boolean, allowAuto: boolean): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return hasImages ? "16:9" : "16:9";
  if (raw === "auto") {
    if (!allowAuto) throw new Error("该模型不支持 auto 宽高比");
    if (!hasImages) return "16:9";
    return "auto";
  }
  if (!RATIOS.includes(raw)) throw new Error("不支持的宽高比：" + raw + "，可选：" + RATIOS.join("、"));
  return raw;
}

function resolveResolution(value: unknown, allowed: string[], defaultValue: string): string {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!raw) return defaultValue;
  if (!allowed.includes(raw)) {
    throw new Error("不支持的分辨率：" + String(value) + "，可选：" + allowed.map(function (item) { return item.toUpperCase(); }).join(" / "));
  }
  return raw;
}

function parseN(value: unknown): number {
  if (value === undefined || value === null) return 1;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 9) throw new Error("生成图片数量（n）须为 1 到 9 的整数");
  return n;
}

function parseSeriesAmount(value: unknown, min: number, max: number): number | string {
  if (value === undefined || value === null) return 4;
  if (typeof value === "string" && value.trim().toLowerCase() === "auto") return "auto";
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error("组图数量须为 " + min + " 到 " + max + " 的整数或 auto");
  return n;
}

function parseBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new Error(label + " 必须为布尔值");
  return value;
}

function validateWeightedPrompt(prompt: string, englishLimit: number, nonEnglishLimit: number) {
  let english = 0;
  let nonEnglish = 0;
  for (const ch of Array.from(prompt)) {
    if (ch.charCodeAt(0) <= 127) english += 1;
    else nonEnglish += 1;
  }
  const weight = english / englishLimit + nonEnglish / nonEnglishLimit;
  if (weight > 1.000001) {
    throw new Error("提示词长度超出限制：纯英文不超过 " + englishLimit + " 字符，纯非英文不超过 " + nonEnglishLimit + " 字符，混合输入须满足 英文/" + englishLimit + " + 非英文/" + nonEnglishLimit + " ≤ 1");
  }
}

function timestamp(): number {
  return Date.now();
}

function validateUrl(url: string, index: number): void {
  if (!URL.canParse(url)) throw new Error("返回的第 " + index + " 张图片地址格式不正确");
  const protocol = new URL(url).protocol;
  if (protocol !== "https:" && protocol !== "http:") {
    throw new Error("返回的第 " + index + " 张图片地址不是 HTTP(S) 地址");
  }
}

function extractV3Assets(data: unknown): MediaAsset[] {
  if (!data || typeof data !== "object") throw new Error("查询任务返回内容格式不正确");
  const result = (data as Record<string, unknown>).task_result;
  if (!result || typeof result !== "object") throw new Error("任务已完成，但返回结果中没有 task_result");
  const record = result as Record<string, unknown>;
  const lists: unknown[] = [];
  if (Array.isArray(record.images)) lists.push(record.images);
  if (Array.isArray(record.series_images)) lists.push(record.series_images);
  const assets: MediaAsset[] = [];
  for (const list of lists) {
    for (const item of list as unknown[]) {
      if (!item || typeof item !== "object") continue;
      const rawUrl = (item as Record<string, unknown>).url;
      const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
      if (!url) continue;
      validateUrl(url, assets.length + 1);
      assets.push({ mediaType: "image", type: "url", url: url });
    }
  }
  if (assets.length === 0) throw new Error("任务已完成，但没有返回可用的图片地址");
  return assets;
}

function extractV4Assets(item: Record<string, unknown>): MediaAsset[] {
  const outputs = item.outputs;
  if (!Array.isArray(outputs)) throw new Error("任务已完成，但返回结果中没有 outputs 列表");
  const assets: MediaAsset[] = [];
  for (const output of outputs) {
    if (!output || typeof output !== "object") continue;
    const record = output as Record<string, unknown>;
    if (typeof record.type === "string" && record.type !== "image") continue;
    const rawUrl = record.url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    validateUrl(url, assets.length + 1);
    assets.push({ mediaType: "image", type: "url", url: url });
  }
  if (assets.length === 0) throw new Error("任务已完成，但没有返回可用的图片地址");
  return assets;
}

async function submitJson(context: Context, apiKey: string, url: string, payload: unknown): Promise<{ json: unknown; text: string }> {
  let response: Response;
  try {
    response = await context.tool.fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: combineSignal(context.signal, SUBMIT_TIMEOUT_MS),
    });
  } catch (err) {
    throw toFetchError(err, "提交图片生成任务", context.signal);
  }
  const body = await readJsonBody(response);
  if (!response.ok) {
    const detail = describeError(context.tool, body.json !== undefined ? body.json : body.text);
    throw new Error("提交图片生成任务失败（HTTP " + response.status + "）：" + (detail || previewText(body.text)));
  }
  if (body.json === undefined) throw new Error("提交成功但返回内容格式不正确：" + previewText(body.text));
  const json = body.json;
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    if (typeof obj.code === "number" && obj.code !== 0) {
      const detail = describeError(context.tool, json);
      throw new Error("提交图片生成任务失败（错误码 " + obj.code + "）：" + (detail || previewText(body.text)));
    }
  }
  return { json: json, text: body.text };
}

function extractV3TaskId(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const data = (json as Record<string, unknown>).data;
  if (!data || typeof data !== "object") return "";
  const raw = (data as Record<string, unknown>).task_id;
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number") return String(raw);
  return "";
}

function extractV4TaskId(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const data = (json as Record<string, unknown>).data;
  if (!data || typeof data !== "object") return "";
  const raw = (data as Record<string, unknown>).id;
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number") return String(raw);
  return "";
}

async function pollTask(tool: ProviderToolkit, outerSignal: AbortSignal | undefined, apiKey: string, taskId: string, kind: string): Promise<MediaAsset[]> {
  const startedAt = timestamp();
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
      if (typeof json.code === "number" && json.code !== 0) {
        const detail = describeError(tool, json);
        throw new Error("查询图片生成任务失败（错误码 " + json.code + "）：" + (detail || previewText(body.text)));
      }
      if (kind === "v3") {
        const data = json.data;
        if (!data || typeof data !== "object") throw new Error("查询任务返回内容格式不正确：" + previewText(body.text));
        const record = data as Record<string, unknown>;
        const status = typeof record.task_status === "string" ? record.task_status.trim().toLowerCase() : "";
        if (status === "succeed" || status === "success") return extractV3Assets(record);
        if (status === "failed" || status === "cancelled" || status === "canceled") {
          const msg = typeof record.task_status_msg === "string" && record.task_status_msg.trim()
            ? record.task_status_msg.trim()
            : describeError(tool, json);
          throw Object.assign(new Error(msg ? "图片生成失败：" + msg : "图片生成失败"), { code: "MEDIA_TASK_FAILED" });
        }
        if (status !== "submitted" && status !== "processing" && status !== "queued") {
          throw new Error("查询任务返回了未知状态：" + (status || "空") + "，返回内容：" + previewText(body.text));
        }
      } else {
        const dataField = json.data;
        let item: Record<string, unknown> | undefined;
        if (Array.isArray(dataField)) {
          for (const candidate of dataField) {
            if (candidate && typeof candidate === "object" && (candidate as Record<string, unknown>).id === taskId) {
              item = candidate as Record<string, unknown>;
              break;
            }
          }
          if (!item && dataField.length > 0 && dataField[0] && typeof dataField[0] === "object") {
            item = dataField[0] as Record<string, unknown>;
          }
        } else if (dataField && typeof dataField === "object") {
          item = dataField as Record<string, unknown>;
        }
        if (!item) throw new Error("查询任务返回内容格式不正确：" + previewText(body.text));
        const status = typeof item.status === "string" ? item.status.trim().toLowerCase() : "";
        if (status === "succeeded" || status === "success") return extractV4Assets(item);
        if (status === "failed" || status === "cancelled" || status === "canceled") {
          const msg = typeof item.message === "string" && item.message.trim() ? item.message.trim() : describeError(tool, json);
          throw Object.assign(new Error(msg ? "图片生成失败：" + msg : "图片生成失败"), { code: "MEDIA_TASK_FAILED" });
        }
        if (status !== "submitted" && status !== "processing" && status !== "queued") {
          throw new Error("查询任务返回了未知状态：" + (status || "空") + "，返回内容：" + previewText(body.text));
        }
      }
      const remaining = TOTAL_WAIT_MS - (timestamp() - startedAt);
      if (remaining <= 0) throw new Error("等待图片生成超时，任务可能仍在处理中");
      await sleep(Math.min(POLL_INTERVAL_MS, remaining), combined);
    }
  } finally {
    clearTimeout(deadlineTimer);
  }
}

export default {
  id: "tokenhubKlingImage",
  label: "腾讯云 TokenHub 可灵生图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · 可灵生图

快手可灵（Kling）图片生成模型，通过腾讯云 TokenHub 异步接口调用：先提交任务，再每 4 秒轮询任务状态直至完成。

## 支持模型
- \`kling-image-v3\`：Kling-Image-v3，文生图 / 单图参考图生图，提示词 2500 字符，1K / 2K，支持负向提示词（仅文生图）、生成数量 1~9。
- \`kling-image-o1\`：Kling-Image-o1，文生图 / 多图参考（最多 10 张），1K / 2K，生成数量 1~9。
- \`kling-image-v3-omni\`：Kling-Image-v3-omni，文生图 / 多图参考 / 系列组图，1K / 2K / 4K，支持单图或组图（2~9 张或 auto）。
- \`kling-image-v4\`：Kling-Image-v4，文生图 / 多图参考，2K / 4K / 8K，支持单图（1~9 张）或组图（2~10 张或 auto），英文 50000 / 非英文 21000 字符限制。
- \`kling-image-v4-long\`：Kling-Image-v4-long，电商详情页或网页设计长图，1K / 2K，无画面比例设置；电商场景需 1~3 张商品参考图，网页场景可选风格/主体参考图。

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏，并在控制台开启对应模型的后付费。

## 界面说明
- 分辨率：\`kling-image-v3 / o1\` 可选 1K / 2K；\`kling-image-v3-omni\` 可选 1K / 2K / 4K；\`kling-image-v4\` 可选 2K / 4K / 8K；\`kling-image-v4-long\` 可选 1K / 2K。
- 比例：除 \`kling-image-v4-long\` 外均支持 16:9 / 9:16 / 1:1 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9。
- 扩展参数按模型展示：负向提示词（v3）、生成数量 n、水印开关、组图模式与组图数量（v3-omni/v4）、长图场景 skill / 页面长度 length / 网页参考图类型（v4-long）。

## 参考图片
- v3：单图参考，传入 \`image\`；o1 / v3-omni：多图参考 \`image_list\`（最多 10 张）。
- v4 / v4-long：以 \`contents\` 中的 \`refer_image\`（长图网页场景支持 \`style_refer_image\` / \`subject_refer_image\`）传入。
- 支持 jpg/jpeg/png；v3 系列单张 ≤ 10MB，v4 / v4-long 单张 ≤ 30MB；Base64 直接传编码字符串（无需 data URI 前缀）。
- 提示词中可使用 \`<<<image_N>>>\`（o1 / v3-omni）或 \`@image_N\`（v4 / v4-long）引用参考图。

## 耗时与输出
异步提交后轮询，最长等待约 15 分钟；返回的图片地址为临时签名地址（约 12 小时有效），由平台转存为工作区文件。`,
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
      id: "kling-image-v3",
      label: "Kling-Image-v3",
      type: "image",
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "singleImage"],
      rules: [
        {
          type: "input",
          field: "negativePrompt",
          title: "负向提示词（仅文生图支持）",
          value: "",
          props: { placeholder: "填写不希望出现的内容" },
        },
        {
          type: "inputNumber",
          field: "n",
          title: "生成数量",
          value: 1,
          props: { min: 1, max: 9, step: 1, precision: 0 },
        },
        { type: "switch", field: "watermark", title: "同时生成含水印结果", value: false },
      ],
    },
    {
      id: "kling-image-o1",
      label: "Kling-Image-o1",
      type: "image",
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "multiReference"],
      rules: [
        {
          type: "inputNumber",
          field: "n",
          title: "生成数量",
          value: 1,
          props: { min: 1, max: 9, step: 1, precision: 0 },
        },
        { type: "switch", field: "watermark", title: "同时生成含水印结果", value: false },
      ],
    },
    {
      id: "kling-image-v3-omni",
      label: "Kling-Image-v3-omni",
      type: "image",
      imageSizes: ["1K", "2K", "4K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "multiReference"],
      rules: [
        {
          type: "select",
          field: "resultType",
          title: "结果类型",
          value: "single",
          options: [
            { label: "单图", value: "single" },
            { label: "系列组图", value: "series" },
          ],
        },
        {
          type: "select",
          field: "seriesAmount",
          title: "组图数量（仅系列组图生效）",
          value: 4,
          options: [
            { label: "自动", value: "auto" },
            { label: "2 张", value: 2 },
            { label: "3 张", value: 3 },
            { label: "4 张", value: 4 },
            { label: "5 张", value: 5 },
            { label: "6 张", value: 6 },
            { label: "7 张", value: 7 },
            { label: "8 张", value: 8 },
            { label: "9 张", value: 9 },
          ],
        },
        {
          type: "inputNumber",
          field: "n",
          title: "生成数量（单图模式生效）",
          value: 1,
          props: { min: 1, max: 9, step: 1, precision: 0 },
        },
        { type: "switch", field: "watermark", title: "同时生成含水印结果", value: false },
      ],
    },
    {
      id: "kling-image-v4",
      label: "Kling-Image-v4",
      type: "image",
      imageSizes: ["2K", "4K", "8K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "multiReference"],
      rules: [
        {
          type: "select",
          field: "resultType",
          title: "结果类型",
          value: "single",
          options: [
            { label: "单图", value: "single" },
            { label: "系列组图", value: "series" },
          ],
        },
        {
          type: "select",
          field: "seriesAmount",
          title: "组图数量（仅系列组图生效）",
          value: 4,
          options: [
            { label: "自动", value: "auto" },
            { label: "2 张", value: 2 },
            { label: "3 张", value: 3 },
            { label: "4 张", value: 4 },
            { label: "5 张", value: 5 },
            { label: "6 张", value: 6 },
            { label: "7 张", value: 7 },
            { label: "8 张", value: 8 },
            { label: "9 张", value: 9 },
            { label: "10 张", value: 10 },
          ],
        },
        {
          type: "inputNumber",
          field: "n",
          title: "生成数量（单图模式生效）",
          value: 1,
          props: { min: 1, max: 9, step: 1, precision: 0 },
        },
        { type: "switch", field: "watermark", title: "同时生成含水印结果", value: false },
      ],
    },
    {
      id: "kling-image-v4-long",
      label: "Kling-Image-v4-long",
      type: "image",
      imageSizes: ["1K", "2K"],
      imageRatios: [],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "skill",
          title: "长图场景",
          value: "ecommerce",
          options: [
            { label: "电商详情页（需 1~3 张商品参考图）", value: "ecommerce" },
            { label: "网页设计", value: "webpage" },
          ],
        },
        {
          type: "select",
          field: "length",
          title: "页面长度（仅电商详情页生效）",
          value: "medium",
          options: [
            { label: "短（约 2~5 功能页）", value: "short" },
            { label: "中（约 6~10 功能页）", value: "medium" },
            { label: "长（约 11~18 功能页）", value: "long" },
          ],
        },
        {
          type: "select",
          field: "referenceKind",
          title: "网页设计参考图类型（skill=webpage 时生效）",
          value: "style_refer_image",
          options: [
            { label: "风格参考图", value: "style_refer_image" },
            { label: "主体参考图", value: "subject_refer_image" },
          ],
        },
        { type: "switch", field: "watermark", title: "同时生成含水印结果", value: false },
      ],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    const model = request && typeof request.model === "string" ? request.model.trim() : "";
    if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
    const common = checkCommonBase(request);
    const prompt = common.prompt;
    const other = common.other;
    const images = common.images;

    if (model === "kling-image-v3") {
      if (!V3_MODELS.includes(model)) throw new Error("不支持的模型：" + model);
      checkOtherKeys(other, ["negativePrompt", "n", "watermark"]);
      if (prompt.length > MAX_PROMPT_V3) throw new Error("提示词不能超过 2500 个字符");
      if (images.length > 1) throw new Error("Kling-Image-v3 仅支持 1 张参考图，当前为 " + images.length + " 张");
      const imageValue = images.length === 1 ? toKlingImageValue(images[0]!, 1, 10 * 1024 * 1024) : undefined;
      let negativePrompt = "";
      if (other.negativePrompt !== undefined && other.negativePrompt !== null) {
        if (typeof other.negativePrompt !== "string") throw new Error("负向提示词（negativePrompt）必须为字符串");
        negativePrompt = other.negativePrompt.trim();
      }
      if (negativePrompt.length > MAX_PROMPT_V3) throw new Error("负向提示词不能超过 2500 个字符");
      if (negativePrompt && imageValue) throw new Error("负向提示词仅在文生图（不传参考图）时支持");
      const ratioRaw = typeof request.ratio === "string" ? request.ratio.trim() : "";
      const aspectRatio = ratioRaw ? resolveRatio(ratioRaw, Boolean(imageValue), false) : "16:9";
      const resolution = resolveResolution(request.size, ["1k", "2k"], "1k");
      const n = parseN(other.n);
      const watermark = parseBoolean(other.watermark, "水印参数（watermark）");
      const payload: Record<string, unknown> = {
        model: model,
        prompt: prompt,
        aspect_ratio: aspectRatio,
        resolution: resolution,
        n: n,
      };
      if (imageValue) payload.image = imageValue;
      if (negativePrompt && !imageValue) payload.negative_prompt = negativePrompt;
      if (watermark !== undefined) payload.watermark_info = { enabled: watermark };
      const submit = await submitJson(this, apiKey, V3_URL, payload);
      const taskId = extractV3TaskId(submit.json);
      if (!taskId) throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(submit.text));
      this.signal?.throwIfAborted();
      await this.saveTaskData?.({ taskId: taskId, model: model, kind: "v3" });
      return pollTask(this.tool, this.signal, apiKey, taskId, "v3");
    }

    if (model === "kling-image-o1" || model === "kling-image-v3-omni") {
      const omni = model === "kling-image-v3-omni";
      checkOtherKeys(other, omni ? ["resultType", "seriesAmount", "n", "watermark"] : ["n", "watermark"]);
      if (prompt.length > MAX_PROMPT_V3) throw new Error("提示词不能超过 2500 个字符");
      if (images.length > 10) throw new Error("该模型最多支持 10 张参考图，当前为 " + images.length + " 张");
      const imageList = images.map(function (item, index) {
        return toKlingImageValue(item, index + 1, 10 * 1024 * 1024);
      });
      const ratioRaw = typeof request.ratio === "string" ? request.ratio.trim() : "";
      const aspectRatio = ratioRaw ? resolveRatio(ratioRaw, imageList.length > 0, true) : (imageList.length > 0 ? "auto" : "16:9");
      const resolution = resolveResolution(request.size, omni ? ["1k", "2k", "4k"] : ["1k", "2k"], "1k");
      const watermark = parseBoolean(other.watermark, "水印参数（watermark）");
      let resultType = "single";
      if (omni && other.resultType !== undefined && other.resultType !== null) {
        const value = String(other.resultType).trim().toLowerCase();
        if (value !== "single" && value !== "series") throw new Error("结果类型（resultType）仅支持 single、series");
        resultType = value;
      }
      const payload: Record<string, unknown> = {
        model: model,
        prompt: prompt,
        aspect_ratio: aspectRatio,
        resolution: resolution,
      };
      if (imageList.length > 0) payload.image_list = imageList;
      if (omni && resultType === "series") {
        payload.result_type = "series";
        payload.series_amount = parseSeriesAmount(other.seriesAmount, 2, 9);
      } else {
        payload.n = parseN(other.n);
        if (omni) payload.result_type = "single";
      }
      if (watermark !== undefined) payload.watermark_info = { enabled: watermark };
      const submit = await submitJson(this, apiKey, V3_URL, payload);
      const taskId = extractV3TaskId(submit.json);
      if (!taskId) throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(submit.text));
      this.signal?.throwIfAborted();
      await this.saveTaskData?.({ taskId: taskId, model: model, kind: "v3" });
      return pollTask(this.tool, this.signal, apiKey, taskId, "v3");
    }

    if (model === "kling-image-v4") {
      checkOtherKeys(other, ["resultType", "seriesAmount", "n", "watermark"]);
      validateWeightedPrompt(prompt, 50000, 21000);
      if (images.length > 10) throw new Error("该模型最多支持 10 张参考图，当前为 " + images.length + " 张");
      const imageValues = images.map(function (item, index) {
        return toKlingImageValue(item, index + 1, 30 * 1024 * 1024);
      });
      const contents: Record<string, unknown>[] = [{ type: "prompt", text: prompt }];
      imageValues.forEach(function (url, index) {
        contents.push({ type: "refer_image", url: url, id: "image_" + (index + 1) });
      });
      let resultType = "single";
      if (other.resultType !== undefined && other.resultType !== null) {
        const value = String(other.resultType).trim().toLowerCase();
        if (value !== "single" && value !== "series") throw new Error("结果类型（resultType）仅支持 single、series");
        resultType = value;
      }
      const settings: Record<string, unknown> = {
        result_type: resultType,
        resolution: resolveResolution(request.size, ["2k", "4k", "8k"], "2k"),
      };
      if (resultType === "series") settings.series_amount = parseSeriesAmount(other.seriesAmount, 2, 10);
      else settings.n = parseN(other.n);
      const ratioRaw = typeof request.ratio === "string" ? request.ratio.trim() : "";
      if (ratioRaw) settings.aspect_ratio = resolveRatio(ratioRaw, imageValues.length > 0, true);
      const payload: Record<string, unknown> = { model: model, contents: contents, settings: settings };
      const watermark = parseBoolean(other.watermark, "水印参数（watermark）");
      if (watermark !== undefined) payload.options = { watermark_info: { enabled: watermark } };
      const submit = await submitJson(this, apiKey, V4_URL, payload);
      const taskId = extractV4TaskId(submit.json);
      if (!taskId) throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(submit.text));
      this.signal?.throwIfAborted();
      await this.saveTaskData?.({ taskId: taskId, model: model, kind: "v4" });
      return pollTask(this.tool, this.signal, apiKey, taskId, "v4");
    }

    // kling-image-v4-long
    checkOtherKeys(other, ["skill", "length", "referenceKind", "watermark"]);
    validateWeightedPrompt(prompt, 166000, 71000);
    let skill = "ecommerce";
    if (other.skill !== undefined && other.skill !== null) {
      const value = String(other.skill).trim().toLowerCase();
      if (value !== "ecommerce" && value !== "webpage") throw new Error("长图场景（skill）仅支持 ecommerce、webpage");
      skill = value;
    }
    const imageValues = images.map(function (item, index) {
      return toKlingImageValue(item, index + 1, 30 * 1024 * 1024);
    });
    if (skill === "ecommerce") {
      if (imageValues.length < 1 || imageValues.length > 3) {
        throw new Error("电商详情页（skill=ecommerce）需要提供 1~3 张商品参考图，当前为 " + imageValues.length + " 张");
      }
    }
    let length = "medium";
    if (other.length !== undefined && other.length !== null) {
      const value = String(other.length).trim().toLowerCase();
      if (value !== "short" && value !== "medium" && value !== "long") throw new Error("页面长度（length）仅支持 short、medium、long");
      length = value;
    }
    let referenceKind = "style_refer_image";
    if (other.referenceKind !== undefined && other.referenceKind !== null) {
      const value = String(other.referenceKind).trim().toLowerCase();
      if (value !== "style_refer_image" && value !== "subject_refer_image") {
        throw new Error("网页参考图类型（referenceKind）仅支持 style_refer_image、subject_refer_image");
      }
      referenceKind = value;
    }
    const contents: Record<string, unknown>[] = [{ type: "prompt", text: prompt }];
    imageValues.forEach(function (url, index) {
      contents.push({
        type: skill === "ecommerce" ? "refer_image" : referenceKind,
        url: url,
        id: "image_" + (index + 1),
      });
    });
    const settings: Record<string, unknown> = {
      skill: skill,
      resolution: resolveResolution(request.size, ["1k", "2k"], "1k"),
    };
    if (skill === "ecommerce") settings.length = length;
    const payload: Record<string, unknown> = { model: model, contents: contents, settings: settings };
    const watermark = parseBoolean(other.watermark, "水印参数（watermark）");
    if (watermark !== undefined) payload.options = { watermark_info: { enabled: watermark } };
    const submit = await submitJson(this, apiKey, V4_LONG_URL, payload);
    const taskId = extractV4TaskId(submit.json);
    if (!taskId) throw new Error("提交成功但接口未返回任务 ID，返回内容：" + previewText(submit.text));
    this.signal?.throwIfAborted();
    await this.saveTaskData?.({ taskId: taskId, model: model, kind: "v4" });
    return pollTask(this.tool, this.signal, apiKey, taskId, "v4");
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
    const model = typeof rawModel === "string" ? rawModel.trim() : "";
    if (model && !MODEL_IDS.includes(model)) throw new Error("恢复任务的数据包含不支持的模型");
    const rawKind = record.kind;
    let kind = typeof rawKind === "string" ? rawKind.trim() : "";
    if (kind !== "v3" && kind !== "v4") kind = model && V4_MODELS.includes(model) ? "v4" : "v3";
    return pollTask(this.tool, this.signal, apiKey, taskId, kind);
  },
};
