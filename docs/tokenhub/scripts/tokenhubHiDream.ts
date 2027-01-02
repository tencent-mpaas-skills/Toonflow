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

type ProviderToolkit = {
  fetch: typeof fetch;
  errorMessage(value: unknown): string;
};

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  tool: ProviderToolkit;
};

const TEXT_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/hidream-image/images/generations";
const EDIT_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/hidream-image/images/edits";
const REQUEST_TIMEOUT_MS = 600000;

const MODEL_IDS: string[] = ["hidream-image-o1-1.5", "hidream-image-o1-1.5-edit"];

const PRESET_SIZES: string[] = [
  "2048x2048",
  "2304x1728",
  "1728x2304",
  "2560x1440",
  "1440x2560",
  "2496x1664",
  "1664x2496",
];

const SIZE_BY_RATIO: Record<string, string> = {
  "1:1": "2048x2048",
  "4:3": "2304x1728",
  "3:4": "1728x2304",
  "16:9": "2560x1440",
  "9:16": "1440x2560",
  "3:2": "2496x1664",
  "2:3": "1664x2496",
};

const MAX_PROMPT_LENGTH = 5000;
const MAX_REFERENCE_IMAGES = 6;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  webp: "image/webp",
  bmp: "image/bmp",
  tiff: "image/tiff",
  gif: "image/gif",
};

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
    const keys = ["message", "msg", "error_message", "detail", "code"];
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
  if (normalized === "image/tif") normalized = "image/tiff";
  if (normalized === "image/x-ms-bmp") normalized = "image/bmp";
  if (!MIME_BY_FORMAT[normalized.replace(/^image\//, "")]) {
    throw new Error("参考图仅支持 png/jpeg/jpg/bmp/tiff/webp/gif 格式，当前为：" + (raw || "未知"));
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
  const rawRatio = typeof ratioValue === "string" ? ratioValue.trim() : "";
  const rawSize = typeof sizeValue === "string" ? sizeValue.trim() : "";
  if (rawSize) {
    const normalized = rawSize.toLowerCase().replace(/×/g, "x");
    if (PRESET_SIZES.includes(normalized)) return normalized;
    if (normalized !== "2k" && normalized !== "auto") {
      throw new Error("不支持的尺寸：" + rawSize + "，可选 2K 或 " + PRESET_SIZES.join("、"));
    }
  }
  if (!rawRatio) return undefined;
  const preset = SIZE_BY_RATIO[rawRatio];
  if (!preset) throw new Error("不支持的宽高比：" + rawRatio + "，可选：" + Object.keys(SIZE_BY_RATIO).join("、"));
  return preset;
}

function extractImageAssets(body: unknown): MediaAsset[] {
  if (!body || typeof body !== "object") throw new Error("返回内容格式不正确");
  const obj = body as Record<string, unknown>;
  const data = obj.data;
  if (!Array.isArray(data)) throw new Error("返回结果中没有 data 列表");
  const assets: MediaAsset[] = [];
  for (let i = 0; i < data.length; i += 1) {
    const item = data[i];
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const rawUrl = record.url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    if (!URL.canParse(url)) throw new Error("返回的第 " + (i + 1) + " 张图片地址格式不正确");
    const protocol = new URL(url).protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      throw new Error("返回的第 " + (i + 1) + " 张图片地址不是 HTTP(S) 地址");
    }
    assets.push({ mediaType: "image", type: "url", url: url });
  }
  if (assets.length === 0) throw new Error("图片生成完成，但没有返回可用的图片地址");
  return assets;
}

export default {
  id: "tokenhubHiDream",
  label: "腾讯云 TokenHub HiDream 生图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · HiDream 生图

智象未来 HiDream 图片生成模型，通过腾讯云 TokenHub 同步接口调用。

## 支持模型
- \`hidream-image-o1-1.5\`：HiDream-O1-Image-1.5，文生图，原生 2K，提示词上限 5000 字符
- \`hidream-image-o1-1.5-edit\`：HiDream-O1-Image-Edit-1.5，图生图 / 图片编辑，支持 1~6 张参考图，原生 2K，提示词上限 5000 字符

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏，并在控制台开启对应模型的后付费。

## 尺寸与比例
两个模型均固定原生 2K 输出，支持 7 档预设比例尺寸：
- 1:1 → 2048x2048
- 4:3 → 2304x1728
- 3:4 → 1728x2304
- 16:9 → 2560x1440
- 9:16 → 1440x2560
- 3:2 → 2496x1664
- 2:3 → 1664x2496

节点选择的分辨率档位为 2K，适配器按所选比例传入对应预设尺寸。

## 参考图片
- 仅 \`hidream-image-o1-1.5-edit\` 支持参考图，1~6 张；\`hidream-image-o1-1.5\` 为纯文生图，不传参考图。
- 支持 jpeg/png/webp/bmp/tiff/gif，单张不超过 20MB；公网 HTTP(S) 链接原样传入，Base64 或二进制图片转换为 data URI 传入。
- 接口限制参考图长宽比需大于 0.25 且小于 4，像素总数大于 16384 且小于 16777216，超限会被上游拒绝。

## 耗时与输出
同步调用，单次通常耗时 30~120 秒，适配器超时设为 10 分钟。返回的图片地址为临时签名地址（约 12 小时有效），由平台转存为工作区文件。`,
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
      id: "hidream-image-o1-1.5",
      label: "HiDream-O1-Image-1.5",
      type: "image",
      imageSizes: ["2K"],
      imageRatios: ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
      mode: ["text"],
    },
    {
      id: "hidream-image-o1-1.5-edit",
      label: "HiDream-O1-Image-Edit-1.5",
      type: "image",
      imageSizes: ["2K"],
      imageRatios: ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
      mode: ["singleImage", "multiReference"],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const model = typeof request.model === "string" ? request.model.trim() : "";
    if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
    const isEdit = model === "hidream-image-o1-1.5-edit";
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请填写提示词");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error("提示词不能超过 5000 个字符");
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
    if (request.other && Object.keys(request.other).length > 0) {
      throw new Error("存在不支持的扩展参数：" + Object.keys(request.other).join("、"));
    }
    if (request.images !== undefined && request.images !== null && !Array.isArray(request.images)) {
      throw new Error("参考图参数格式不正确");
    }
    const images: MediaInput[] = Array.isArray(request.images) ? request.images : [];
    if (isEdit) {
      if (images.length < 1) throw new Error("图片编辑模型需要提供 1~6 张参考图");
      if (images.length > MAX_REFERENCE_IMAGES) {
        throw new Error("图片编辑模型最多支持 " + MAX_REFERENCE_IMAGES + " 张参考图，当前为 " + images.length + " 张");
      }
    } else if (images.length > 0) {
      throw new Error("文生图模型不支持参考图，请选择 HiDream-O1-Image-Edit-1.5");
    }
    const imageUrls = images.map(function (item, index) {
      return toReferenceImageUrl(item, index + 1);
    });
    const size = resolveSize(request.ratio, request.size);
    const payload: Record<string, unknown> = { model: model, prompt: prompt };
    if (isEdit) payload.images = imageUrls;
    if (size) payload.size = size;
    let response: Response;
    try {
      response = await this.tool.fetch(isEdit ? EDIT_ENDPOINT : TEXT_ENDPOINT, {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: combineSignal(this.signal, REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw toFetchError(err, "提交图片生成请求", this.signal);
    }
    const body = await readJsonBody(response);
    if (!response.ok) {
      const detail = describeError(this.tool, body.json !== undefined ? body.json : body.text);
      throw new Error("图片生成失败（HTTP " + response.status + "）：" + (detail || previewText(body.text)));
    }
    if (body.json === undefined) {
      throw new Error("图片生成返回内容格式不正确：" + previewText(body.text));
    }
    this.signal?.throwIfAborted();
    return extractImageAssets(body.json);
  },
};
