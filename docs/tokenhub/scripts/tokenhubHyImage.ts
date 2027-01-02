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

const BASE = "https://tokenhub.tencentmaas.com/v1/wand/hunyuan-image";
const V3_URL = BASE + "/v3-generation";
const V35_URL = BASE + "/generation";
const V35_PREVIEW_URL = BASE + "/v35-generation";
const REQUEST_TIMEOUT_MS = 600000;

const MODEL_IDS: string[] = ["hy-image-v3", "hy-image-v3.5", "hy-image-v3.5-preview"];

const RATIOS: string[] = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"];
const SIZE_BY_RATIO_V3: Record<string, string> = {
  "1:1": "1024x1024",
  "4:3": "1024x768",
  "3:4": "768x1024",
  "16:9": "1280x720",
  "9:16": "720x1280",
  "3:2": "1152x768",
  "2:3": "768x1152",
  "21:9": "1232x528",
};

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
};

const V35_MODES: string[] = [
  "",
  "single_realistic",
  "single_non_realistic",
  "single_non_local_edit",
  "single_local_edit",
  "multi",
  "transparent_normal",
  "transparent_local_edit",
];

const V35_TEXT_MODES = ["single_realistic", "single_non_realistic"];
const V35_IMAGE_MODES = ["single_non_local_edit", "single_local_edit"];

const MAX_FOOTNOTE_LENGTH = 16;
const MAX_SEED_JS = 9007199254740991;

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
  if (!MIME_BY_FORMAT[normalized.replace(/^image\//, "")]) {
    throw new Error("参考图仅支持 png/jpeg/jpg 格式，当前为：" + (raw || "未知"));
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

function toImageValue(input: MediaInput, index: number, maxBytes: number): string {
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
      if (base64ByteLength(payload) > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
      return "data:" + mime + ";base64," + payload;
    }
    if (!URL.canParse(url)) throw new Error("第 " + index + " 张参考图地址无效");
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("第 " + index + " 张参考图仅支持 HTTP(S) 公网链接或 Base64 图片");
    }
    if (parsed.username || parsed.password || parsed.hash) {
      throw new Error("第 " + index + " 张参考图地址不能包含账号密码或片段");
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
    if (base64ByteLength(data) > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
    return "data:" + mime + ";base64," + data;
  }
  if (input.type === "binary") {
    const mime = normalizeImageMime(input.mimeType);
    const bytes = input.data;
    if (!(bytes instanceof Uint8Array)) throw new Error("第 " + index + " 张参考图的二进制数据无效");
    if (bytes.byteLength === 0) throw new Error("第 " + index + " 张参考图内容为空");
    if (bytes.byteLength > maxBytes) throw new Error("第 " + index + " 张参考图超过大小限制");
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
  return { width: width, height: height };
}

function parseExplicitSize(rawSize: string): { width: number; height: number } | undefined {
  const match = /^(\d{2,5})[xX×](\d{2,5})$/.exec(rawSize);
  if (!match) return undefined;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function fitSize(ratio: { width: number; height: number }, targetPixels: number, minDim: number, maxDim: number, maxArea: number): string {
  const r = ratio.width / ratio.height;
  let total = Math.min(targetPixels, maxArea);
  const minAreaForRatio = r >= 1 ? minDim * minDim * r : (minDim * minDim) / r;
  if (total < minAreaForRatio) total = minAreaForRatio;
  if (total > maxArea) throw new Error("当前宽高比超出模型尺寸限制");
  let width = Math.round(Math.sqrt(total * r) / 16) * 16;
  let height = Math.round(Math.sqrt(total / r) / 16) * 16;
  width = Math.min(maxDim, Math.max(minDim, width));
  height = Math.min(maxDim, Math.max(minDim, height));
  if (width * height > maxArea) {
    const scale = Math.sqrt(maxArea / (width * height));
    width = Math.max(minDim, Math.floor((width * scale) / 16) * 16);
    height = Math.max(minDim, Math.floor((height * scale) / 16) * 16);
  }
  let guard = 0;
  while (width * height > maxArea && guard < 4096) {
    guard += 1;
    if (width >= height) width -= 16;
    else height -= 16;
    if (width < minDim || height < minDim) throw new Error("当前宽高比超出模型尺寸限制");
  }
  if (width * height > maxArea) throw new Error("无法计算符合限制的输出尺寸");
  return width + "x" + height;
}

function validateExplicitSize(size: { width: number; height: number }, minDim: number, maxDim: number, maxArea: number): string {
  if (size.width < minDim || size.height < minDim || size.width > maxDim || size.height > maxDim) {
    throw new Error("图像宽高需在 " + minDim + " 到 " + maxDim + " 像素之间");
  }
  if (size.width * size.height > maxArea) {
    throw new Error("图像总像素不能超过 " + maxArea);
  }
  return size.width + "x" + size.height;
}

function validateFootnote(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error("水印文字（footnote）必须为字符串");
  const text = value.trim();
  if (!text) return undefined;
  if (Array.from(text).length > MAX_FOOTNOTE_LENGTH) throw new Error("水印文字（footnote）最多 16 个字符");
  return text;
}

function validateSeed(value: unknown, max: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  const seed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(seed) || seed < 0 || seed > max) {
    throw new Error("种子（seed）须为 0 到 " + max + " 的整数");
  }
  return seed > 0 ? seed : undefined;
}

function extractSimpleAssets(body: unknown): MediaAsset[] {
  if (!body || typeof body !== "object") throw new Error("返回内容格式不正确");
  const obj = body as Record<string, unknown>;
  const data = obj.data;
  if (!Array.isArray(data)) throw new Error("返回结果中没有 data 列表");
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
  if (assets.length === 0) throw new Error("图片生成完成，但没有返回可用的图片地址");
  return assets;
}

function extractChatAssets(tool: ProviderToolkit, body: unknown): MediaAsset[] {
  if (!body || typeof body !== "object") throw new Error("返回内容格式不正确");
  const obj = body as Record<string, unknown>;
  const errorField = obj.error;
  const status = typeof obj.status === "string" ? obj.status.trim().toLowerCase() : "";
  if (errorField !== undefined && errorField !== null || status === "failed" || status === "cancelled" || status === "canceled") {
    const detail = describeError(tool, body);
    throw Object.assign(new Error(detail ? "图片生成失败：" + detail : "图片生成失败"), { code: "MEDIA_TASK_FAILED" });
  }
  const choices = obj.choices;
  if (!Array.isArray(choices)) throw new Error("返回结果中没有 choices 列表");
  const assets: MediaAsset[] = [];
  for (let i = 0; i < choices.length; i += 1) {
    const choice = choices[i];
    if (!choice || typeof choice !== "object") continue;
    const delta = (choice as Record<string, unknown>).delta;
    if (!delta || typeof delta !== "object") continue;
    const image = (delta as Record<string, unknown>).image;
    if (!image || typeof image !== "object") continue;
    const rawUrl = (image as Record<string, unknown>).url;
    const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
    if (!url) continue;
    if (!URL.canParse(url)) throw new Error("返回的第 " + (i + 1) + " 张图片地址格式不正确");
    const protocol = new URL(url).protocol;
    if (protocol !== "https:" && protocol !== "http:") {
      throw new Error("返回的第 " + (i + 1) + " 张图片地址不是 HTTP(S) 地址");
    }
    assets.push({ mediaType: "image", type: "url", url: url });
  }
  if (assets.length === 0) {
    const detail = describeError(tool, body);
    throw new Error(detail ? "图片生成失败：" + detail : "图片生成完成，但没有返回可用的图片地址");
  }
  return assets;
}

function buildChatMessages(prompt: string, imageUrls: string[]): unknown[] {
  const content: Record<string, unknown>[] = [];
  for (const url of imageUrls) {
    content.push({ type: "image_url", image_url: { url: url } });
  }
  content.push({ type: "text", text: prompt });
  return [{ role: "user", content: content }];
}

async function postJson(context: Context, apiKey: string, url: string, payload: unknown): Promise<{ json: unknown; text: string; status: number }> {
  let response: Response;
  try {
    response = await context.tool.fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: combineSignal(context.signal, REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw toFetchError(err, "提交图片生成请求", context.signal);
  }
  const body = await readJsonBody(response);
  if (!response.ok) {
    const detail = describeError(context.tool, body.json !== undefined ? body.json : body.text);
    throw new Error("图片生成失败（HTTP " + response.status + "）：" + (detail || previewText(body.text)));
  }
  if (body.json === undefined) {
    throw new Error("图片生成返回内容格式不正确：" + previewText(body.text));
  }
  return { json: body.json, text: body.text, status: response.status };
}

function checkCommon(request: ImageRequest, model: string): { prompt: string; other: Record<string, unknown>; images: MediaInput[] } {
  if (!request || typeof request !== "object") throw new Error("请求参数无效");
  if (!MODEL_IDS.includes(model)) throw new Error("不支持的模型：" + (model || "未指定"));
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写提示词");
  if (request.n !== undefined && request.n !== null && request.n !== 1) {
    throw new Error("该接口不支持生成数量参数，每次请求生成对应模式的结果");
  }
  if (request.mask !== undefined && request.mask !== null) throw new Error("该接口不接受蒙版输入，请使用局部编辑模式");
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

function checkOtherKeys(other: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error("存在不支持的扩展参数：" + key);
  }
}

export default {
  id: "tokenhubHyImage",
  label: "腾讯云 TokenHub 混元生图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `# 腾讯云 TokenHub · 混元生图

腾讯混元图片生成模型，通过腾讯云 TokenHub 同步接口调用，三个模型参数与界面各不相同。

## 支持模型
- \`hy-image-v3\`：Hy-Image-3.0，文生图 / 参考生图，提示词上限 8192 字符，支持 0~3 张参考图、尺寸、种子、prompt 改写与水印脚注，面积上限 1024×1024。
- \`hy-image-v3.5\`：Hy-Image-3.5，Chat/Messages 协议，文生图 / 参考生图 / 局部编辑 / 组图 / 透明图，单条消息最多 5 张参考图，尺寸宽高 256~8192 且面积不超过 4,194,304（2K）。
- \`hy-image-v3.5-preview\`：Hy-Image-3.5-preview，Chat/Messages 协议，支持多图输入、外部搜索增强，尺寸宽高 256~8192 且面积不超过 16,777,216（4K）。

## 填写 API Key
在 TokenHub 控制台获取 API Key，填入供应商设置中的「API Key」栏，并在控制台开启对应模型的后付费。

## 界面参数说明
- 分辨率与比例：节点选择的分辨率档位和比例会换算为符合文档约束的宽高像素值传入。
  - \`hy-image-v3\`：1K，按面积不超过 1024×1024、宽高 512~2048 计算。
  - \`hy-image-v3.5\`：1K（面积约 2,359,296）/ 2K（面积约 4,194,304）。
  - \`hy-image-v3.5-preview\`：1K / 1.5K / 2K / 4K，4K 按面积约 16,777,216 计算。
- 扩展参数：
  - \`hy-image-v3\`：生成种子（seed，0 随机）、水印文字（footnote，最多 16 字符）、prompt 改写（revise，默认开启）。
  - \`hy-image-v3.5\`：生成模式（写实/非写实/参考生成/局部编辑/组图/透明图）、自动组图、种子、水印文字、AIGC 标识、参考图缩放面积上限。
  - \`hy-image-v3.5-preview\`：种子、水印文字、外部搜索增强、会话 ID、参考图缩放面积上限。

## 参考图片
- \`hy-image-v3\`：0~3 张，png/jpeg/jpg，单张 ≤ 10MB。
- \`hy-image-v3.5\`：单条消息最多 5 张，\`hy-image-v3.5-preview\`：最多 20 张；png/jpeg/jpg，单张 ≤ 20MB。
- 公网 HTTP(S) 直链原样传入（不支持带账号密码或片段的 URL），Base64 或二进制图片转换为 data URI 传入。

## 耗时与输出
同步调用，耗时可能较长，适配器超时设为 10 分钟。返回的图片地址为临时签名地址，平台会自动下载转存。`,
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
      id: "hy-image-v3",
      label: "Hy-Image-3.0",
      type: "image",
      imageSizes: ["1K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "inputNumber",
          field: "seed",
          title: "生成种子（0 为随机）",
          value: 0,
          props: { min: 0, max: 4294967295, step: 1, precision: 0 },
        },
        {
          type: "input",
          field: "footnote",
          title: "水印文字（右下角，最多 16 字符）",
          value: "",
          props: { maxlength: 16, placeholder: "留空不添加水印" },
        },
        { type: "switch", field: "revise", title: "自动改写提示词", value: true },
      ],
    },
    {
      id: "hy-image-v3.5",
      label: "Hy-Image-3.5",
      type: "image",
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "select",
          field: "generationMode",
          title: "生成模式",
          value: "",
          options: [
            { label: "自动判断", value: "" },
            { label: "写实单图（文生图）", value: "single_realistic" },
            { label: "非写实单图（文生图）", value: "single_non_realistic" },
            { label: "参考生成（图生图）", value: "single_non_local_edit" },
            { label: "局部编辑（图生图）", value: "single_local_edit" },
            { label: "组图", value: "multi" },
            { label: "透明素材生成", value: "transparent_normal" },
            { label: "透明图抠取主体", value: "transparent_local_edit" },
          ],
        },
        { type: "switch", field: "allowAutoMulti", title: "允许自动组图", value: false },
        {
          type: "inputNumber",
          field: "seed",
          title: "生成种子（0 为随机）",
          value: 0,
          props: { min: 0, max: 9007199254740991, step: 1, precision: 0 },
        },
        {
          type: "input",
          field: "footnote",
          title: "水印文字（右下角，最多 16 字符）",
          value: "",
          props: { maxlength: 16, placeholder: "留空不添加水印" },
        },
        { type: "switch", field: "enableImplicitLabel", title: "添加 AIGC 元数据标识", value: true },
        {
          type: "inputNumber",
          field: "resizeMaxPixels",
          title: "参考图缩放面积上限",
          value: 1048576,
          props: { min: 16384, max: 4194304, step: 16384, precision: 0 },
        },
      ],
    },
    {
      id: "hy-image-v3.5-preview",
      label: "Hy-Image-3.5-preview",
      type: "image",
      imageSizes: ["1K", "1.5K", "2K", "4K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      mode: ["text", "singleImage", "multiReference"],
      rules: [
        {
          type: "inputNumber",
          field: "seed",
          title: "生成种子（0 为随机）",
          value: 0,
          props: { min: 0, max: 9007199254740991, step: 1, precision: 0 },
        },
        {
          type: "input",
          field: "footnote",
          title: "水印文字（右下角，最多 16 字符）",
          value: "",
          props: { maxlength: 16, placeholder: "留空不添加水印" },
        },
        { type: "switch", field: "useSearchTool", title: "外部搜索增强", value: false },
        {
          type: "input",
          field: "session",
          title: "会话 ID（可选，用于多轮一致性调度）",
          value: "",
          props: { maxlength: 128, placeholder: "留空不指定" },
        },
        {
          type: "inputNumber",
          field: "resizeMaxPixels",
          title: "参考图缩放面积上限",
          value: 1048576,
          props: { min: 16384, max: 4194304, step: 16384, precision: 0 },
        },
      ],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = requireApiKey(this);
    const model = request && typeof request.model === "string" ? request.model.trim() : "";
    const common = checkCommon(request, model);
    const prompt = common.prompt;
    const other = common.other;
    const images = common.images;

    if (model === "hy-image-v3") {
      checkOtherKeys(other, ["seed", "footnote", "revise"]);
      if (prompt.length > 8192) throw new Error("提示词不能超过 8192 个字符");
      if (images.length > 3) throw new Error("该模型最多支持 3 张参考图，当前为 " + images.length + " 张");
      const imageUrls = images.map(function (item, index) {
        return toImageValue(item, index + 1, 10 * 1024 * 1024);
      });
      const rawRatio = typeof request.ratio === "string" ? request.ratio.trim() : "";
      const rawSize = typeof request.size === "string" ? request.size.trim() : "";
      let size: string | undefined;
      if (rawSize) {
        const explicit = parseExplicitSize(rawSize);
        if (explicit) size = validateExplicitSize(explicit, 512, 2048, 1024 * 1024);
        else if (rawSize.toLowerCase() !== "1k" && rawSize.toLowerCase() !== "auto") {
          throw new Error("不支持的尺寸：" + rawSize + "，请使用 1K 或 512~2048 像素的宽x高");
        }
      }
      if (!size) {
        if (rawRatio) {
          const preset = SIZE_BY_RATIO_V3[rawRatio];
          if (!preset) throw new Error("不支持的宽高比：" + rawRatio + "，可选：" + Object.keys(SIZE_BY_RATIO_V3).join("、"));
          size = preset;
        }
      }
      const seed = validateSeed(other.seed, 4294967295);
      const footnote = validateFootnote(other.footnote);
      let revise: boolean | undefined;
      if (other.revise !== undefined && other.revise !== null) {
        if (typeof other.revise !== "boolean") throw new Error("提示词改写参数（revise）必须为布尔值");
        revise = other.revise;
      }
      const payload: Record<string, unknown> = { model: model, prompt: prompt };
      if (imageUrls.length > 0) payload.images = imageUrls;
      if (size) payload.size = size;
      if (seed !== undefined) payload.seed = seed;
      if (footnote) payload.footnote = footnote;
      if (revise !== undefined) payload.revise = revise;
      const result = await postJson(this, apiKey, V3_URL, payload);
      this.signal?.throwIfAborted();
      return extractSimpleAssets(result.json);
    }

    if (model === "hy-image-v3.5") {
      checkOtherKeys(other, ["generationMode", "allowAutoMulti", "seed", "footnote", "enableImplicitLabel", "resizeMaxPixels"]);
      if (images.length > 5) throw new Error("该模型单条消息最多保留前 5 张参考图，当前为 " + images.length + " 张");
      const imageUrls = images.map(function (item, index) {
        return toImageValue(item, index + 1, 20 * 1024 * 1024);
      });
      const hasImages = imageUrls.length > 0;
      const taskType = hasImages ? "image2image" : "text2image";
      const rawMode = other.generationMode === undefined || other.generationMode === null ? "" : String(other.generationMode).trim();
      if (rawMode && !V35_MODES.includes(rawMode)) throw new Error("不支持的生成模式：" + rawMode);
      if (rawMode && V35_TEXT_MODES.includes(rawMode) && hasImages) {
        throw new Error("生成模式 " + rawMode + " 仅支持文生图，请移除参考图或切换为图生图模式");
      }
      if (rawMode && V35_IMAGE_MODES.includes(rawMode) && !hasImages) {
        throw new Error("生成模式 " + rawMode + " 需要提供参考图");
      }
      const rawRatio = typeof request.ratio === "string" ? request.ratio.trim() : "";
      const ratio = parseRatio(rawRatio);
      const rawSize = typeof request.size === "string" ? request.size.trim() : "";
      const TIER_PIXELS: Record<string, number> = { "1k": 2359296, "2k": 4194304 };
      let size: string | undefined;
      if (rawSize) {
        const explicit = parseExplicitSize(rawSize);
        if (explicit) size = validateExplicitSize(explicit, 256, 8192, 4194304);
        else {
          const tier = rawSize.toLowerCase();
          if (tier !== "auto" && !TIER_PIXELS[tier]) {
            throw new Error("不支持的尺寸：" + rawSize + "，可选 1K / 2K 或 256~8192 像素的宽x高");
          }
          if (tier !== "auto" && ratio) size = fitSize(ratio, TIER_PIXELS[tier], 256, 8192, 4194304);
        }
      } else if (ratio) {
        size = fitSize(ratio, TIER_PIXELS["2k"], 256, 8192, 4194304);
      }
      const payload: Record<string, unknown> = {
        model: model,
        task_type: taskType,
        messages: buildChatMessages(prompt, imageUrls),
      };
      if (rawMode) payload.generation_mode = rawMode;
      else if (other.allowAutoMulti === true) payload.allow_auto_multi = true;
      else if (other.allowAutoMulti !== undefined && other.allowAutoMulti !== null && typeof other.allowAutoMulti !== "boolean") {
        throw new Error("自动组图参数（allowAutoMulti）必须为布尔值");
      }
      if (size) payload.size = size;
      const seed = validateSeed(other.seed, MAX_SEED_JS);
      if (seed !== undefined) payload.seed = seed;
      const footnote = validateFootnote(other.footnote);
      if (footnote) payload.footnote = footnote;
      if (other.enableImplicitLabel !== undefined && other.enableImplicitLabel !== null) {
        if (typeof other.enableImplicitLabel !== "boolean") throw new Error("AIGC 标识参数（enableImplicitLabel）必须为布尔值");
        payload.enable_implicit_label = other.enableImplicitLabel;
      }
      if (other.resizeMaxPixels !== undefined && other.resizeMaxPixels !== null) {
        const value = Number(other.resizeMaxPixels);
        if (!Number.isInteger(value) || value <= 0 || value > 16777216) throw new Error("参考图缩放面积上限（resizeMaxPixels）无效");
        payload.resize_max_pixels = value;
      }
      const result = await postJson(this, apiKey, V35_URL, payload);
      this.signal?.throwIfAborted();
      return extractChatAssets(this.tool, result.json);
    }

    // hy-image-v3.5-preview
    checkOtherKeys(other, ["seed", "footnote", "useSearchTool", "session", "resizeMaxPixels"]);
    if (images.length > 20) throw new Error("该模型最多支持 20 张参考图，当前为 " + images.length + " 张");
    const imageUrls = images.map(function (item, index) {
      return toImageValue(item, index + 1, 20 * 1024 * 1024);
    });
    const rawRatio = typeof request.ratio === "string" ? request.ratio.trim() : "";
    const ratio = parseRatio(rawRatio);
    const rawSize = typeof request.size === "string" ? request.size.trim() : "";
    const TIER_PIXELS: Record<string, number> = { "1k": 1048576, "1.5k": 2359296, "2k": 4194304, "4k": 16777216 };
    let size: string | undefined;
    if (rawSize) {
      const explicit = parseExplicitSize(rawSize);
      if (explicit) size = validateExplicitSize(explicit, 256, 8192, 16777216);
      else {
        const tier = rawSize.toLowerCase();
        if (tier !== "auto" && !TIER_PIXELS[tier]) {
          throw new Error("不支持的尺寸：" + rawSize + "，可选 1K / 1.5K / 2K / 4K 或 256~8192 像素的宽x高");
        }
        if (tier !== "auto" && ratio) size = fitSize(ratio, TIER_PIXELS[tier], 256, 8192, 16777216);
      }
    } else if (ratio) {
      size = fitSize(ratio, TIER_PIXELS["1.5k"], 256, 8192, 16777216);
    }
    const payload: Record<string, unknown> = {
      model: model,
      messages: buildChatMessages(prompt, imageUrls),
    };
    if (size) payload.size = size;
    const seed = validateSeed(other.seed, MAX_SEED_JS);
    if (seed !== undefined) payload.seed = seed;
    const footnote = validateFootnote(other.footnote);
    if (footnote) payload.footnote = footnote;
    if (other.useSearchTool !== undefined && other.useSearchTool !== null) {
      if (typeof other.useSearchTool !== "boolean") throw new Error("外部搜索增强参数（useSearchTool）必须为布尔值");
      payload.use_search_tool = { value: other.useSearchTool };
    }
    if (other.session !== undefined && other.session !== null) {
      if (typeof other.session !== "string") throw new Error("会话 ID（session）必须为字符串");
      const session = other.session.trim();
      if (session.length > 128) throw new Error("会话 ID（session）不能超过 128 个字符");
      if (session) payload.session = session;
    }
    if (other.resizeMaxPixels !== undefined && other.resizeMaxPixels !== null) {
      const value = Number(other.resizeMaxPixels);
      if (!Number.isInteger(value) || value <= 0 || value > 16777216) throw new Error("参考图缩放面积上限（resizeMaxPixels）无效");
      payload.resize_max_pixels = value;
    }
    const result = await postJson(this, apiKey, V35_PREVIEW_URL, payload);
    this.signal?.throwIfAborted();
    return extractChatAssets(this.tool, result.json);
  },
};
