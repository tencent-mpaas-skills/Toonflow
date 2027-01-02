type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" };

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  images?: MediaInput[];
  videos?: MediaInput[];
  audios?: MediaInput[];
  voice?: string;
  speed?: number;
  volume?: number;
  pitch?: number;
  language?: string;
  format?: string;
  sampleRate?: number;
  other?: Record<string, unknown>;
};

type ProviderTaskData = { [key: string]: unknown };

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: ProviderTaskData) => Promise<void>;
  tool: { fetch: typeof globalThis.fetch; errorMessage?: (value: unknown) => string };
};

const PROVIDER_ID = "tokenhubWandVideoViralClone";
const MODEL_ID = "wand-video-viral-clone";
const TOOL_NAME = "WAND 动作复刻";
const TASK_KIND = "tokenhubWandVideoViralClone";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/tool/video-viral-clone";
const TASK_URL_PREFIX = SUBMIT_URL + "/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 7200000;
const POLL_INTERVAL_MS = 5000;
const MAX_DATA_URL_BYTES = 20 * 1024 * 1024;
const ALLOWED_OTHER = ["referenceVideo", "mode", "version", "duration", "aspectRatio", "resolution", "productImages", "contentPrompt", "personaImages", "outfitImages", "backgroundImages"];
const REQUEST_TTS_KEYS = ["voice", "speed", "volume", "pitch", "language", "format", "sampleRate"];

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const error = new Error("操作已取消");
  error.name = "AbortError";
  return error;
}

function ensureNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(abortError(signal)); return; }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => { if (timer !== undefined) clearTimeout(timer); signal?.removeEventListener("abort", onAbort); };
    const onAbort = () => { if (settled) return; settled = true; cleanup(); reject(abortError(signal)); };
    timer = setTimeout(() => { if (settled) return; settled = true; cleanup(); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function readApiKey(ctx: Context): string {
  const key = typeof ctx.config?.apiKey === "string" ? ctx.config.apiKey.trim() : "";
  if (!key) throw new Error("请先在供应商设置中填写 API Key");
  return key;
}

function publicUrl(value: unknown, label: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) throw new Error(label + "必须是可访问的 http(s) 链接");
  return text;
}

function mediaToVideoUrl(input: MediaInput, label: string): string {
  if (!input || typeof input !== "object") throw new Error(label + "内容无效");
  if (input.type === "url") return publicUrl(input.url, label);
  let raw = "";
  if (input.type === "base64") {
    raw = typeof input.data === "string" ? input.data.trim() : "";
    const match = /^data:[^;]+;base64,(.*)$/is.exec(raw);
    if (match) raw = match[1]!.trim();
    if (!raw) throw new Error(label + "内容为空");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error(label + "Base64 内容无效");
    const padding = raw.endsWith("==") ? 2 : raw.endsWith("=") ? 1 : 0;
    const bytes = Math.floor(raw.length * 3 / 4) - padding;
    if (bytes > MAX_DATA_URL_BYTES) throw new Error(label + "转为 Base64 后不能超过 20 MB，请改用公网视频链接");
  } else if (input.type === "binary") {
    if (!input.data || typeof input.data.byteLength !== "number" || !input.data.byteLength) throw new Error(label + "内容为空");
    if (input.data.byteLength > MAX_DATA_URL_BYTES) throw new Error(label + "不能超过 20 MB，请改用公网视频链接");
    raw = Buffer.from(input.data).toString("base64");
  } else {
    throw new Error(label + "来源类型不支持");
  }
  const mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0]!.trim().toLowerCase() : "";
  if (!mime.startsWith("video/")) throw new Error(label + "仅支持视频文件");
  return "data:" + mime + ";base64," + raw;
}

function videoUrlFromRequest(request: AudioRequest): string {
  const videos = request.videos ?? [];
  if (!videos.length) throw new Error("请选择视频素材");
  if (videos.length > 1) throw new Error(TOOL_NAME + "一次仅支持 1 个视频");
  return mediaToVideoUrl(videos[0]!, "输入视频");
}

function readOther(request: AudioRequest): Record<string, unknown> {
  const other = request.other;
  if (other === undefined) return {};
  if (!other || typeof other !== "object" || Array.isArray(other)) throw new Error("other 必须为对象");
  for (const key of Object.keys(other)) {
    if (!ALLOWED_OTHER.includes(key)) throw new Error("不支持的专属参数：" + key);
  }
  return other;
}

function validateRequest(request: AudioRequest): Record<string, unknown> {
  if (!request || typeof request !== "object") throw new Error("请求参数无效");
  if (request.model !== MODEL_ID) throw new Error("不支持的模型，仅支持 " + MODEL_ID);
  if ((request.images?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0) {
    throw new Error(TOOL_NAME + "仅支持输入视频，不支持图片或音频参考");
  }
  for (const key of REQUEST_TTS_KEYS) {
    if ((request as Record<string, unknown>)[key] !== undefined) throw new Error(TOOL_NAME + "不支持语音合成参数：" + key);
  }
  return readOther(request);
}

function readString(other: Record<string, unknown>, key: string): string {
  const value = other[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(key + " 必须为字符串");
  return value.trim();
}

function readInt(other: Record<string, unknown>, key: string, label: string, min: number, max: number, fallback: number): number {
  const value = other[key];
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(label + "需为 " + min + "~" + max + " 的整数");
  }
  return value;
}

function readResolution(other: Record<string, unknown>, label: string, maxShortEdge = 0): string {
  const value = readString(other, "resolution");
  if (!value) return "";
  const match = /^(\d{2,5})[xX](\d{2,5})$/.exec(value);
  if (!match) throw new Error(label + "格式应为 宽x高，例如 1920x1080");
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 128 || width > 8192 || height < 128 || height > 8192) throw new Error(label + "宽高需在 128~8192 之间");
  if (maxShortEdge && Math.min(width, height) > maxShortEdge) throw new Error(label + "短边不能超过 " + maxShortEdge);
  return width + "x" + height;
}

function readCodec(other: Record<string, unknown>): string {
  const value = readString(other, "codec");
  if (!value) return "";
  const codec = value.toUpperCase();
  if (!["H264", "H265", "AV1"].includes(codec)) throw new Error("视频编码仅支持 H264、H265、AV1");
  return codec;
}

function readContainer(other: Record<string, unknown>): string {
  const value = readString(other, "container");
  if (!value) return "";
  const container = value.toUpperCase();
  if (container !== "MP4") throw new Error("封装格式仅支持 MP4");
  return container;
}

function readMaxVideoBitrate(other: Record<string, unknown>): number {
  const value = other.maxVideoBitrate;
  if (value === undefined || value === null || value === "" || value === 0) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 128 || value > 35000) {
    throw new Error("视频平均码率上限需为 128~35000 kbps 的整数（0 为不指定）");
  }
  return value;
}

function readImageList(other: Record<string, unknown>, key: string, label: string): string[] {
  const raw = other[key];
  if (raw === undefined || raw === null) return [];
  let items: string[] = [];
  if (Array.isArray(raw)) items = raw.map(item => String(item ?? ""));
  else if (typeof raw === "string") items = raw.split(/\r?\n/).map(item => item.trim());
  else throw new Error(label + "必须为多行文本或链接数组");
  return items.map(item => item.trim()).filter(Boolean).map(item => publicUrl(item, label));
}

function taskErrorDetail(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const err = value as Record<string, unknown>;
    const message = typeof err.message === "string" ? err.message.trim()
      : typeof err.message_zh === "string" ? err.message_zh.trim() : "";
    const code = err.code !== undefined && err.code !== null ? String(err.code) : "";
    return [code ? `[${code}]` : "", message].filter(Boolean).join(" ").trim();
  }
  return "";
}

function describeError(data: unknown, raw: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (obj.error !== undefined) {
      const detail = taskErrorDetail(obj.error);
      if (detail) return detail;
    }
    for (const key of ["message", "msg", "status_msg", "detail"]) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    if (typeof obj.code === "string" && obj.code.trim()) return obj.code.trim();
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "未知错误";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
}

async function fetchWithTimeout(ctx: Context, url: string, init: { method: string; headers: Record<string, string>; body?: string }, timeoutMs: number): Promise<{ ok: boolean; status: number; text: string }> {
  ensureNotAborted(ctx.signal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => { controller.abort(); };
  ctx.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await ctx.tool.fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: controller.signal });
    const text = await response.text();
    return { ok: response.ok, status: response.status, text };
  } catch (error) {
    if (ctx.signal?.aborted) throw abortError(ctx.signal);
    if (timedOut) throw new Error("网络请求超时（" + Math.round(timeoutMs / 1000) + " 秒）");
    throw error;
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener("abort", onAbort);
  }
}

function parseJson(text: string): unknown {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

async function submitTask(ctx: Context, apiKey: string, payload: Record<string, unknown>): Promise<string> {
  let result: { ok: boolean; status: number; text: string };
  try {
    result = await fetchWithTimeout(ctx, SUBMIT_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }, SUBMIT_TIMEOUT_MS);
  } catch (error) {
    if (ctx.signal?.aborted) throw abortError(ctx.signal);
    throw new Error(TOOL_NAME + "请求失败：" + (error instanceof Error ? error.message : String(error)));
  }
  const parsed = parseJson(result.text);
  if (!result.ok) {
    throw new Error(TOOL_NAME + "任务提交失败（HTTP " + result.status + "）：" + describeError(parsed, result.text));
  }
  if (!parsed || typeof parsed !== "object") throw new Error(TOOL_NAME + "任务提交返回内容无法解析");
  const body = parsed as Record<string, unknown>;
  if (body.error) throw new Error(TOOL_NAME + "任务提交失败：" + describeError(body, result.text));
  const taskId = typeof body.task_id === "string" ? body.task_id.trim() : "";
  if (!taskId) throw new Error(TOOL_NAME + "接口未返回任务 ID");
  return taskId;
}

async function waitForResult(ctx: Context, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  const taskUrl = TASK_URL_PREFIX + encodeURIComponent(taskId);
  while (true) {
    ensureNotAborted(ctx.signal);
    if (Date.now() > deadline) throw new Error("等待" + TOOL_NAME + "任务超时，任务可能仍在处理中（任务编号：" + taskId + "）");
    await sleep(POLL_INTERVAL_MS, ctx.signal);
    let result: { ok: boolean; status: number; text: string };
    try {
      result = await fetchWithTimeout(ctx, taskUrl, {
        method: "GET",
        headers: { Authorization: "Bearer " + apiKey },
      }, QUERY_TIMEOUT_MS);
    } catch (error) {
      if (ctx.signal?.aborted) throw abortError(ctx.signal);
      continue;
    }
    if (result.status === 429 || result.status >= 500) continue;
    const parsed = parseJson(result.text);
    if (!result.ok) {
      throw new Error("查询" + TOOL_NAME + "任务失败（HTTP " + result.status + "）：" + describeError(parsed, result.text));
    }
    if (!parsed || typeof parsed !== "object") throw new Error("查询" + TOOL_NAME + "任务返回内容无法解析");
    const body = parsed as Record<string, unknown>;
    const status = typeof body.status === "string" ? body.status.trim().toLowerCase() : "";
    if (status === "queued" || status === "in_progress" || status === "running" || status === "pending") continue;
    if (status === "failed" || status === "timeouted" || status === "timed_out" || status === "cancelled" || status === "canceled") {
      const detail = taskErrorDetail(body.error) || "任务状态为 " + status;
      throw Object.assign(new Error(TOOL_NAME + "失败：" + detail), { code: "MEDIA_TASK_FAILED" });
    }
    if (status === "completed" || status === "succeeded" || status === "success") {
      const output = body.output;
      const fileUrl = output && typeof output === "object" && typeof (output as Record<string, unknown>).file_url === "string"
        ? String((output as Record<string, unknown>).file_url).trim() : "";
      if (!fileUrl) throw new Error(TOOL_NAME + "任务已完成但未返回结果视频地址");
      return [{ mediaType: "video", type: "url", url: publicUrl(fileUrl, "结果视频地址"), mimeType: "video/mp4" }];
    }
    if (body.error) {
      const detail = taskErrorDetail(body.error) || "任务执行失败";
      throw Object.assign(new Error(TOOL_NAME + "失败：" + detail), { code: "MEDIA_TASK_FAILED" });
    }
    throw new Error(TOOL_NAME + "任务状态异常：" + (status || "未知"));
  }
}

function buildPayload(request: AudioRequest): Record<string, unknown> {
  const other = validateRequest(request);
  const videoUrl = (() => {
    const override = readString(other, "referenceVideo");
    if (override) return publicUrl(override, "参考视频链接");
    const videos = request.videos ?? [];
    if (!videos.length) throw new Error("请选择视频素材或在参数中填写参考视频公网链接");
    if (videos.length > 1) throw new Error(TOOL_NAME + "一次仅支持 1 个视频");
    const video = videos[0]!;
    if (video.type !== "url") throw new Error("动作复刻的参考视频仅支持 http(s) 公网链接，不支持 Base64 或本地视频；请在参数中填写参考视频公网链接");
    return publicUrl(video.url, "参考视频链接");
  })();
  const mode = readString(other, "mode") || "motion";
  if (mode !== "motion") throw new Error("复刻方式仅支持 motion");
  const version = readString(other, "version") || "1.0-flash";
  if (!["1.0-flash", "1.0-pro"].includes(version)) throw new Error("模型版本仅支持 1.0-flash 或 1.0-pro");
  let duration = 0;
  const durationValue = other.duration;
  if (durationValue !== undefined && durationValue !== null && durationValue !== "" && durationValue !== 0) {
    if (typeof durationValue !== "number" || !Number.isInteger(durationValue)) throw new Error("成片时长必须为整数秒");
    const max = version === "1.0-pro" ? 30 : 15;
    if (durationValue < 4 || durationValue > max) throw new Error("成片时长需为 4~" + max + " 的整数秒（" + version + "，0 为不指定）");
    duration = durationValue;
  }
  const aspectRatio = readString(other, "aspectRatio");
  const aspects = ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9", "adaptive"];
  if (aspectRatio) {
    if (!aspects.includes(aspectRatio)) throw new Error("成片宽高比仅支持 16:9、4:3、1:1、3:4、9:16、21:9、adaptive");
    if (aspectRatio === "adaptive" && version !== "1.0-pro") throw new Error("adaptive 宽高比仅 1.0-pro 支持");
  }
  const resolutionRaw = readString(other, "resolution");
  let resolution = "";
  if (resolutionRaw) {
    resolution = resolutionRaw.toUpperCase();
    if (!["720P", "1080P"].includes(resolution)) throw new Error("成片分辨率仅支持 720P 或 1080P");
  }
  const productImages = readImageList(other, "productImages", "商品参考图");
  const personaImages = readImageList(other, "personaImages", "人物参考图");
  const outfitImages = readImageList(other, "outfitImages", "服装参考图");
  const backgroundImages = readImageList(other, "backgroundImages", "背景参考图");
  if (version === "1.0-flash" && productImages.length + personaImages.length + outfitImages.length + backgroundImages.length > 9) {
    throw new Error("1.0-flash 参考图最多 9 张（商品、人物、服装、背景合计）");
  }
  const userPrompt = readString(other, "contentPrompt");
  const payload: Record<string, unknown> = { video_url: videoUrl };
  if (other.mode !== undefined) payload.mode = mode;
  if (other.version !== undefined) payload.version = version;
  if (duration > 0) payload.duration = duration;
  if (aspectRatio) payload.aspect_ratio = aspectRatio;
  if (resolution) payload.resolution = resolution;
  if (productImages.length) payload.product = { images: productImages };
  if (personaImages.length) payload.persona = { images: personaImages };
  if (userPrompt) payload.content = { user_prompt: userPrompt };
  if (outfitImages.length || backgroundImages.length) {
    const reference: Record<string, unknown> = {};
    if (outfitImages.length) reference.outfits = outfitImages;
    if (backgroundImages.length) reference.backgrounds = backgroundImages;
    payload.reference = reference;
  }
  return payload;
}

export default {
  id: "tokenhubWandVideoViralClone",
  label: "腾讯云 TokenHub WAND 动作复刻",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: "腾讯云 TokenHub · WAND 动作复刻（video-viral-clone）\n\n- 异步任务：POST /v1/wand/tool/video-viral-clone 提交，轮询 GET /v1/wand/tool/video-viral-clone/tasks/{task_id}，完成后读取 output.file_url。\n- 参考视频 video_url 仅支持 http(s) 公网 URL，不支持 Base64；本地画布视频无法直接使用，请在“参考视频公网链接”中填写可访问链接。\n- 参数：mode（仅 motion，默认 motion）、version（1.0-flash 默认 / 1.0-pro）、duration（秒，0 为不指定；flash 4~15，pro 4~30，且不能超过参考视频时长）、aspect_ratio（16:9/4:3/1:1/3:4/9:16/21:9/adaptive，adaptive 仅 pro）、resolution（720P 默认 / 1080P）。\n- 可选参考：商品图 product.images、人物图 persona.images、服装图 reference.outfits、背景图 reference.backgrounds（面板每行一个 http(s) 图片链接，flash 合计最多 9 张）；content.user_prompt 补充要求。\n- 结果视频链接有效期 24 小时，平台会自动下载并保存到项目素材。",
  rules: [
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off", placeholder: "腾讯云 TokenHub 控制台获取的 API Key" },
      validate: [{ required: true, message: "请填写 TokenHub API Key" }],
    },
  ],
  models: [
    {
      id: "wand-video-viral-clone",
      label: "WAND 动作复刻",
      type: "tool",
      rules: [
  {
    "type": "input",
    "field": "referenceVideo",
    "title": "参考视频公网链接（可选，仅 http(s)；画布视频为本地文件时需填写）",
    "value": "",
    "props": {
      "placeholder": "填写可访问的公网参考视频链接"
    }
  },
  {
    "type": "select",
    "field": "mode",
    "title": "复刻方式",
    "value": "motion",
    "options": [
      {
        "label": "motion（动作复刻）",
        "value": "motion"
      }
    ]
  },
  {
    "type": "select",
    "field": "version",
    "title": "模型版本",
    "value": "1.0-flash",
    "options": [
      {
        "label": "1.0-flash（默认，快速）",
        "value": "1.0-flash"
      },
      {
        "label": "1.0-pro（效果更好，支持更多参考）",
        "value": "1.0-pro"
      }
    ]
  },
  {
    "type": "inputNumber",
    "field": "duration",
    "title": "成片时长（秒，0 为不指定；1.0-flash 4~15，1.0-pro 4~30，不超过参考视频时长）",
    "value": 0,
    "props": {
      "min": 0,
      "max": 30,
      "step": 1,
      "precision": 0
    }
  },
  {
    "type": "select",
    "field": "aspectRatio",
    "title": "成片宽高比",
    "value": "",
    "options": [
      {
        "label": "自动（不指定）",
        "value": ""
      },
      {
        "label": "16:9",
        "value": "16:9"
      },
      {
        "label": "4:3",
        "value": "4:3"
      },
      {
        "label": "1:1",
        "value": "1:1"
      },
      {
        "label": "3:4",
        "value": "3:4"
      },
      {
        "label": "9:16",
        "value": "9:16"
      },
      {
        "label": "21:9",
        "value": "21:9"
      },
      {
        "label": "adaptive（仅 1.0-pro）",
        "value": "adaptive"
      }
    ]
  },
  {
    "type": "select",
    "field": "resolution",
    "title": "成片分辨率",
    "value": "720P",
    "options": [
      {
        "label": "720P",
        "value": "720P"
      },
      {
        "label": "1080P",
        "value": "1080P"
      }
    ]
  },
  {
    "type": "input",
    "field": "productImages",
    "title": "商品参考图 URL（每行一个 http(s) 链接，可选）",
    "value": "",
    "props": {
      "type": "textarea",
      "rows": 2,
      "placeholder": "每行一个公网商品图片链接"
    }
  },
  {
    "type": "input",
    "field": "contentPrompt",
    "title": "补充要求（节奏、镜头或场景描述，可选）",
    "value": "",
    "props": {
      "type": "textarea",
      "rows": 2,
      "placeholder": "如：保持原视频的卡点节奏"
    }
  },
  {
    "type": "input",
    "field": "personaImages",
    "title": "人物参考图 URL（每行一个 http(s) 链接，可选）",
    "value": "",
    "props": {
      "type": "textarea",
      "rows": 2,
      "placeholder": "每行一个公网人物图片链接"
    }
  },
  {
    "type": "input",
    "field": "outfitImages",
    "title": "服装参考图 URL（每行一个 http(s) 链接，可选）",
    "value": "",
    "props": {
      "type": "textarea",
      "rows": 2,
      "placeholder": "每行一个公网服装图片链接"
    }
  },
  {
    "type": "input",
    "field": "backgroundImages",
    "title": "背景参考图 URL（每行一个 http(s) 链接，可选）",
    "value": "",
    "props": {
      "type": "textarea",
      "rows": 2,
      "placeholder": "每行一个公网背景图片链接"
    }
  }
],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    const payload = buildPayload(request);
    const taskId = await submitTask(this, apiKey, payload);
    await this.saveTaskData?.({ kind: TASK_KIND, model: MODEL_ID, taskId });
    return await waitForResult(this, apiKey, taskId);
  },
  async resumeTask(this: Context, data: any): Promise<MediaAsset[]> {
    const apiKey = readApiKey(this);
    if (!data || typeof data !== "object" || data.kind !== TASK_KIND || data.model !== MODEL_ID || typeof data.taskId !== "string" || !data.taskId.trim()) {
      throw new Error(TOOL_NAME + "任务恢复数据无效");
    }
    return await waitForResult(this, apiKey, data.taskId.trim());
  },
};
