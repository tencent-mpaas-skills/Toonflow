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

const GENERATION_URL = "https://tokenhub.tencentmaas.com/v1/wand/si-image/generation";
const REQUEST_TIMEOUT_MS = 300000;

const MODEL_IDS: string[] = [
  "seedream-image-v5.5",
  "seedream-image-v5.0-pro",
  "seedream-image-v5.0-lite",
  "seedream-image-v5.0-flash",
];

type ModelSpec = {
  maxImages: number;
  tiers: string[];
  tierPixels: Record<string, number>;
  minPixels: number;
  maxPixels: number;
  supportsBackground: boolean;
  supportsLayer: boolean;
  supportsFast: boolean;
  supportsSequential: boolean;
  supportsWebSearch: boolean;
};

const STANDARD_TIERS = ["1K", "1.5K", "2K"];
const LITE_TIERS = ["2K", "3K", "4K"];

const MODEL_SPECS: Record<string, ModelSpec> = {
  "seedream-image-v5.5": {
    maxImages: 10,
    tiers: STANDARD_TIERS,
    tierPixels: { "1K": 1024 * 1024, "1.5K": 1536 * 1536, "2K": 2048 * 2048 },
    minPixels: 1280 * 720,
    maxPixels: 4624220,
    supportsBackground: true,
    supportsLayer: true,
    supportsFast: false,
    supportsSequential: false,
    supportsWebSearch: false,
  },
  "seedream-image-v5.0-pro": {
    maxImages: 10,
    tiers: STANDARD_TIERS,
    tierPixels: { "1K": 1024 * 1024, "1.5K": 1536 * 1536, "2K": 2048 * 2048 },
    minPixels: 1280 * 720,
    maxPixels: 4624220,
    supportsBackground: true,
    supportsLayer: true,
    supportsFast: true,
    supportsSequential: false,
    supportsWebSearch: false,
  },
  "seedream-image-v5.0-flash": {
    maxImages: 10,
    tiers: STANDARD_TIERS,
    tierPixels: { "1K": 1024 * 1024, "1.5K": 1536 * 1536, "2K": 2048 * 2048 },
    minPixels: 1280 * 720,
    maxPixels: 4624220,
    supportsBackground: true,
    supportsLayer: true,
    supportsFast: false,
    supportsSequential: false,
    supportsWebSearch: false,
  },
  "seedream-image-v5.0-lite": {
    maxImages: 14,
    tiers: LITE_TIERS,
    tierPixels: { "2K": 2048 * 2048, "3K": 3072 * 3072, "4K": 4096 * 4096 },
    minPixels: 2560 * 1440,
    maxPixels: 4096 * 4096,
    supportsBackground: false,
    supportsLayer: false,
    supportsFast: false,
    supportsSequential: true,
    supportsWebSearch: true,
  },
};

const ALLOWED_OTHER = new Set([
  "outputFormat",
  "watermark",
  "background",
  "layerDecomposition",
  "optimizePromptMode",
  "sequentialImageGeneration",
  "maxImages",
  "webSearch",
]);

const MAX_PROMPT_LENGTH = 600;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const MIN_RATIO = 1 / 16;
const MAX_RATIO = 16;

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  webp: "image/webp",
  bmp: "image/bmp",
  tiff: "image/tiff",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

const OUTPUT_FORMATS: Record<string, string> = {
  png: "png",
  jpeg: "jpeg",
  jpg: "jpeg",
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
    throw new Error("参考图仅支持 jpeg/png/webp/bmp/tiff/gif/heic/heif 格式，当前为：" + (raw || "未知"));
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
      if (base64ByteLength(payload) > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 30MB 大小限制");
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
    if (base64ByteLength(data) > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 30MB 大小限制");
    return "data:" + mime + ";base64," + data;
  }
  if (input.type === "binary") {
    const mime = normalizeImageMime(input.mimeType);
    const bytes = input.data;
    if (!(bytes instanceof Uint8Array)) throw new Error("第 " + index + " 张参考图的二进制数据无效");
    if (bytes.byteLength === 0) throw new Error("第 " + index + " 张参考图内容为空");
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("第 " + index + " 张参考图超过 30MB 大小限制");
    return "data:" + mime + ";base64," + Buffer.from(bytes).toString("base64");
  }
  throw new Error("第 " + index + " 张参考图类型不受支持");
}

function parseRatio(value: string | undefined): { width: number; height: number } | undefined {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return undefined;
  const match = /^(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)$/.exec(raw);
  if (!match) throw new Error("不支持的宽高比：" + raw + "，示例：1:1、16:9");
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!(width > 0) || !(height > 0)) throw new Error("不支持的宽高比：" + raw);
  const ratio = width / height;
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) throw new Error("宽高比超出范围，宽高比范围为 1/16 到 16");
  return { width: width, height: height };
}

function fitPixelSize(ratio: { width: number; height: number }, targetPixels: number, spec: ModelSpec): string {
  const r = ratio.width / ratio.height;
  const total = Math.min(spec.maxPixels, Math.max(spec.minPixels, targetPixels));
  let width = Math.max(16, Math.round(Math.sqrt(total * r)));
  let height = Math.max(16, Math.round(Math.sqrt(total / r)));
  if (width / height > MAX_RATIO) width = Math.floor(height * MAX_RATIO);
  if (height / width > MAX_RATIO) height = Math.floor(width * MAX_RATIO);
  let actual = width * height;
  if (actual > spec.maxPixels || actual < spec.minPixels) {
    const scale = Math.sqrt(total / actual);
    width = Math.max(16, Math.round(width * scale));
    height = Math.max(16, Math.round(height * scale));
    if (width / height > MAX_RATIO) width = Math.floor(height * MAX_RATIO);
    if (height / width > MAX_RATIO) height = Math.floor(width * MAX_RATIO);
    actual = width * height;
  }
  if (actual < spec.minPixels || actual > spec.maxPixels) {
    throw new Error("无法为该宽高比生成符合模型像素范围要求的尺寸");
  }
  return width + "x" + height;
}

function resolveSize(model: string, spec: ModelSpec, ratioValue: string | undefined, sizeValue: string | undefined): string | undefined {
  const ratio = parseRatio(ratioValue);
  const rawSize = typeof sizeValue === "string" ? sizeValue.trim() : "";
  if (!rawSize) {
    if (!ratio) return undefined;
    const defaultTier = spec.tiers.includes("2K") ? "2K" : spec.tiers[0];
    return fitPixelSize(ratio, spec.tierPixels[defaultTier], spec);
  }
  const tier = rawSize.toUpperCase();
  if (spec.tiers.includes(tier)) {
    if (!ratio) return tier;
    return fitPixelSize(ratio, spec.tierPixels[tier], spec);
  }
  const sizeMatch = /^(\d{2,5})[xX×](\d{2,5})$/.exec(rawSize);
  if (sizeMatch) {
    const width = Number(sizeMatch[1]);
    const height = Number(sizeMatch[2]);
    if (width < 15 || height < 15) throw new Error("图像宽高须大于 14 像素");
    const r = width / height;
    if (r < MIN_RATIO || r > MAX_RATIO) throw new Error("尺寸宽高比超出范围，宽高比范围为 1/16 到 16");
    const pixels = width * height;
    if (pixels < spec.minPixels || pixels > spec.maxPixels) {
      throw new Error("尺寸总像素超出范围，请在 " + spec.minPixels + " 到 " + spec.maxPixels + " 之间选择");
    }
    return width + "x" + height;
  }
  throw new Error("不支持的尺寸：" + rawSize + "，可选 " + spec.tiers.join(" / ") + " 或像素尺寸（如 2048x2048）");
}

function resolveOutputFormat(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = String(value).trim().toLowerCase();
  if (!raw) return undefined;
  const mapped = OUTPUT_FORMATS[raw];
  if (!mapped) throw new Error("输出格式仅支持 png、jpeg，当前为：" + raw);
  return mapped;
}

function extractImageAssets(body: unknown): MediaAsset[] {
  if (!body || typeof body !== "object") throw new Error("返回内容格式不正确");
  const obj = body as Record<string, unknown>;
  if (obj.error !== undefined && obj.error !== null) {
    const detail = describeError({ errorMessage: () => "" } as unknown as ProviderToolkit, body);
    throw new Error("图片生成失败：" + (detail || previewText(JSON.stringify(body))));
  }
  const data = obj.data;
  if (!Array.isArray(data)) throw new Error("返回结果中没有 data 列表");
  const assets: MediaAsset[] = [];
  for (let i = 0; i < data.length; i += 1) {
    const item = data[i];
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const rawUrl = record.url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (url) {
      if (!URL.canParse(url)) throw new Error("返回的第 " + (i + 1) + " 张图片地址格式不正确");
      const protocol = new URL(url).protocol;
      if (protocol !== "https:" && protocol !== "http:") {
        throw new Error("返回的第 " + (i + 1) + " 张图片地址不是 HTTP(S) 地址");
      }
      assets.push({ mediaType: "image", type: "url", url: url });
      continue;
    }
    const rawB64 = record.b64_json;
    if (typeof rawB64 === "string" && rawB64.trim()) {
      let dataPart = rawB64.trim();
      let mime = "";
      if (/^data:/i.test(dataPart)) {
        const match = /^data:([^;,]+)((?:;[^,]*)?),([\s\S]*)$/i.exec(dataPart);
        if (match) {
          mime = normalizeImageMime(match[1]);
          dataPart = match[3].replace(/\s+/g, "");
        }
      }
      if (!mime) {
        const format = typeof record.output_format === "string" ? record.output_format.trim().toLowerCase() : "";
        mime = MIME_BY_FORMAT[format] || "image/png";
      }
      if (!dataPart) continue;
      assets.push({ mediaType: "image", type: "base64", data: dataPart, mimeType: mime });
    }
  }
  if (assets.length === 0) throw new Error("图片生成完成，但没有返回可用的图片数据");
  return assets;
}

export default {
  id: "tokenhubSeedream",
  label: "腾讯云 TokenHub Seedream 生图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · Seedream 生图

火山引擎 Seedream 图片生成模型，通过腾讯云 TokenHub 接口调用（\`POST /v1/wand/si-image/generation\`），支持参考生图与文生图。

## 支持模型
- \`seedream-image-v5.5\`：Seedream-Image-v5.5，1K / 1.5K / 2K，最多 10 张参考图
- \`seedream-image-v5.0-pro\`：Seedream-Image-v5.0-pro，1K / 1.5K / 2K，最多 10 张参考图
- \`seedream-image-v5.0-lite\`：Seedream-Image-v5.0-lite，2K / 3K / 4K，最多 14 张参考图
- \`seedream-image-v5.0-flash\`：Seedream-Image-v5.0-flash，1K / 1.5K / 2K，最多 10 张参考图

提示词上限 600 字符。传入参考图即为参考生图，不传即为文生图。

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏。

## 尺寸与比例
- 文档推荐按分辨率档位由模型决定宽高比；本适配器将节点选择的「分辨率档位 + 比例」换算为符合文档总像素范围与宽高比范围的 \`宽x高\` 像素值传入（宽高比范围 1/16 到 16）。
- \`seedream-image-v5.5 / v5.0-pro / v5.0-flash\` 总像素范围：1280x720（921600）到 4624220；\`seedream-image-v5.0-lite\` 总像素范围：2560x1440（3686400）到 4096x4096（16777216）。
- 未选择尺寸与比例时使用接口默认值（标准模型默认 2K，lite 默认 2048x2048）。

## 扩展参数（模型设置中可选）
- 图片格式：png / jpeg
- 水印：是否添加「AI 生成」水印
- 背景（透明通道，v5.5 / pro / flash）：transparent / opaque / auto（auto 仅 v5.5）
- 图层拆分（v5.5 / pro / flash）：开启后返回底图与最多 16 个透明图层
- 提示词优化模式（pro）：standard / fast
- 组图模式（lite）：auto / disabled，最大生成数量 1-15
- 联网搜索（lite）：开启 tools.web_search

## 参考图片
- 公网 HTTP(S) 图片链接原样传入 \`images\`。
- Base64 或二进制图片会转换为 \`data:<mime>;base64,...\` 传入；支持 jpeg/png/webp/bmp/tiff/gif/heic/heif，单张不超过 30MB，Base64 总请求体不超过 20MB。

## 输出
接口同步返回图片地址（12 小时内有效）或 Base64 数据，适配器会转存为工作区文件。`,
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
      id: "seedream-image-v5.5",
      label: "Seedream-Image-v5.5",
      type: "image",
      imageSizes: ["1K", "1.5K", "2K"],
      imageRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "outputFormat",
          title: "图片格式",
          value: "png",
          options: [
            { label: "PNG", value: "png" },
            { label: "JPEG", value: "jpeg" },
          ],
        },
        { type: "switch", field: "watermark", title: "添加水印", value: false },
        {
          type: "select",
          field: "background",
          title: "背景透明通道",
          value: "opaque",
          options: [
            { label: "不透明背景", value: "opaque" },
            { label: "透明背景", value: "transparent" },
            { label: "自动判断", value: "auto" },
          ],
        },
        { type: "switch", field: "layerDecomposition", title: "图层拆分", value: false },
      ],
    },
    {
      id: "seedream-image-v5.0-pro",
      label: "Seedream-Image-v5.0-pro",
      type: "image",
      imageSizes: ["1K", "1.5K", "2K"],
      imageRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "outputFormat",
          title: "图片格式",
          value: "png",
          options: [
            { label: "PNG", value: "png" },
            { label: "JPEG", value: "jpeg" },
          ],
        },
        { type: "switch", field: "watermark", title: "添加水印", value: false },
        {
          type: "select",
          field: "background",
          title: "背景透明通道",
          value: "opaque",
          options: [
            { label: "不透明背景", value: "opaque" },
            { label: "透明背景", value: "transparent" },
          ],
        },
        { type: "switch", field: "layerDecomposition", title: "图层拆分", value: false },
        {
          type: "select",
          field: "optimizePromptMode",
          title: "提示词优化模式",
          value: "standard",
          options: [
            { label: "标准模式（质量更高）", value: "standard" },
            { label: "快速模式（耗时更短）", value: "fast" },
          ],
        },
      ],
    },
    {
      id: "seedream-image-v5.0-lite",
      label: "Seedream-Image-v5.0-lite",
      type: "image",
      imageSizes: ["2K", "3K", "4K"],
      imageRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "outputFormat",
          title: "图片格式",
          value: "png",
          options: [
            { label: "PNG", value: "png" },
            { label: "JPEG", value: "jpeg" },
          ],
        },
        { type: "switch", field: "watermark", title: "添加水印", value: false },
        {
          type: "select",
          field: "sequentialImageGeneration",
          title: "组图模式",
          value: "disabled",
          options: [
            { label: "关闭（仅生成一张）", value: "disabled" },
            { label: "自动判断（可生成组图）", value: "auto" },
          ],
        },
        {
          type: "inputNumber",
          field: "maxImages",
          title: "组图最大生成数量",
          value: 4,
          props: { min: 1, max: 15, step: 1, precision: 0 },
        },
        { type: "switch", field: "webSearch", title: "联网搜索", value: false },
      ],
    },
    {
      id: "seedream-image-v5.0-flash",
      label: "Seedream-Image-v5.0-flash",
      type: "image",
      imageSizes: ["1K", "1.5K", "2K"],
      imageRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "outputFormat",
          title: "图片格式",
          value: "png",
          options: [
            { label: "PNG", value: "png" },
            { label: "JPEG", value: "jpeg" },
          ],
        },
        { type: "switch", field: "watermark", title: "添加水印", value: false },
        {
          type: "select",
          field: "background",
          title: "背景透明通道",
          value: "opaque",
          options: [
            { label: "不透明背景", value: "opaque" },
            { label: "透明背景", value: "transparent" },
          ],
        },
        { type: "switch", field: "layerDecomposition", title: "图层拆分", value: false },
      ],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const model = typeof request.model === "string" ? request.model.trim() : "";
    if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
    const spec = MODEL_SPECS[model];
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请填写提示词");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error("提示词不能超过 600 个字符");
    if (request.n !== undefined && request.n !== null && request.n !== 1) {
      throw new Error("该接口不支持生成数量参数，每次生成 1 张图片");
    }
    if (request.mask !== undefined && request.mask !== null) throw new Error("该接口不支持蒙版输入");
    if (request.quality !== undefined && request.quality !== null && String(request.quality).trim() !== "") {
      throw new Error("该接口不支持画质档位（quality）参数");
    }
    const other = request.other && typeof request.other === "object" ? request.other : {};
    const otherKeys = Object.keys(other);
    for (const key of otherKeys) {
      if (!ALLOWED_OTHER.has(key)) throw new Error("存在不支持的扩展参数：" + key);
    }

    const formatValue = other.outputFormat !== undefined ? other.outputFormat : request.outputFormat;
    const outputFormat = resolveOutputFormat(formatValue);

    let watermark: boolean | undefined;
    if (other.watermark !== undefined && other.watermark !== null) {
      if (typeof other.watermark !== "boolean") throw new Error("水印参数（watermark）必须为布尔值");
      watermark = other.watermark;
    }

    let background: string | undefined;
    if (other.background !== undefined && other.background !== null && String(other.background).trim() !== "") {
      const value = String(other.background).trim().toLowerCase();
      if (!spec.supportsBackground) throw new Error("该模型不支持背景透明通道参数（background）");
      if (value !== "transparent" && value !== "opaque" && value !== "auto") {
        throw new Error("背景透明通道仅支持 transparent、opaque、auto");
      }
      if (value === "auto" && model !== "seedream-image-v5.5") {
        throw new Error("auto 背景模式仅 seedream-image-v5.5 支持");
      }
      background = value;
    }

    let layerDecomposition: boolean | undefined;
    if (other.layerDecomposition !== undefined && other.layerDecomposition !== null) {
      if (!spec.supportsLayer) throw new Error("该模型不支持图层拆分参数（layerDecomposition）");
      if (typeof other.layerDecomposition !== "boolean") throw new Error("图层拆分参数（layerDecomposition）必须为布尔值");
      layerDecomposition = other.layerDecomposition;
    }

    let optimizePromptMode: string | undefined;
    if (other.optimizePromptMode !== undefined && other.optimizePromptMode !== null && String(other.optimizePromptMode).trim() !== "") {
      const value = String(other.optimizePromptMode).trim().toLowerCase();
      if (value === "fast" && !spec.supportsFast) {
        throw new Error("该模型不支持 fast 提示词优化模式");
      }
      if (value !== "standard" && value !== "fast") {
        throw new Error("提示词优化模式仅支持 standard、fast");
      }
      optimizePromptMode = value;
    }

    let sequentialImageGeneration: string | undefined;
    if (other.sequentialImageGeneration !== undefined && other.sequentialImageGeneration !== null && String(other.sequentialImageGeneration).trim() !== "") {
      const value = String(other.sequentialImageGeneration).trim().toLowerCase();
      if (!spec.supportsSequential) throw new Error("该模型不支持组图模式参数（sequentialImageGeneration）");
      if (value !== "auto" && value !== "disabled") throw new Error("组图模式仅支持 auto、disabled");
      sequentialImageGeneration = value;
    }

    let maxImages: number | undefined;
    if (other.maxImages !== undefined && other.maxImages !== null) {
      if (!spec.supportsSequential) throw new Error("该模型不支持组图最大生成数量参数（maxImages）");
      const value = typeof other.maxImages === "number" ? other.maxImages : Number(other.maxImages);
      if (!Number.isInteger(value) || value < 1 || value > 15) {
        throw new Error("组图最大生成数量（maxImages）须为 1 到 15 的整数");
      }
      maxImages = value;
    }

    let webSearch = false;
    if (other.webSearch !== undefined && other.webSearch !== null) {
      if (!spec.supportsWebSearch) throw new Error("该模型不支持联网搜索参数（webSearch）");
      if (typeof other.webSearch !== "boolean") throw new Error("联网搜索参数（webSearch）必须为布尔值");
      webSearch = other.webSearch;
    }

    if (request.images !== undefined && request.images !== null && !Array.isArray(request.images)) {
      throw new Error("参考图参数格式不正确");
    }
    const images: MediaInput[] = Array.isArray(request.images) ? request.images : [];
    if (images.length > spec.maxImages) {
      throw new Error("该模型最多支持 " + spec.maxImages + " 张参考图，当前为 " + images.length + " 张");
    }
    const imageUrls = images.map(function (item, index) {
      return toReferenceImageUrl(item, index + 1);
    });
    let encodedBytes = 0;
    for (const url of imageUrls) {
      if (/^data:/i.test(url)) encodedBytes += url.length;
    }
    if (encodedBytes > MAX_BODY_BYTES) {
      throw new Error("参考图总大小超过 20MB（Base64 编码后），请减少参考图数量或压缩图片");
    }

    const size = resolveSize(model, spec, request.ratio, request.size);

    const payload: Record<string, unknown> = { model: model, prompt: prompt };
    if (size) payload.size = size;
    if (imageUrls.length > 0) payload.images = imageUrls;
    if (outputFormat) payload.output_format = outputFormat;
    if (watermark !== undefined) payload.watermark = watermark;
    if (background) payload.background = background;
    if (layerDecomposition !== undefined) payload.layer_decomposition = layerDecomposition;
    if (optimizePromptMode) payload.optimize_prompt_options = { mode: optimizePromptMode };
    if (sequentialImageGeneration) payload.sequential_image_generation = sequentialImageGeneration;
    if (sequentialImageGeneration === "auto" && maxImages !== undefined) {
      payload.sequential_image_generation_options = { max_images: maxImages };
    }
    if (webSearch) payload.tools = { type: "web_search" };

    let response: Response;
    try {
      response = await this.tool.fetch(GENERATION_URL, {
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
