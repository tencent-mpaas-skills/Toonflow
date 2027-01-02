type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" };

type VideoMode = string | string[];

type VideoRequest = {
  model: string;
  prompt: string;
  mode?: VideoMode;
  images?: MediaInput[];
  videos?: MediaInput[];
  audios?: MediaInput[];
  firstFrame?: MediaInput;
  lastFrame?: MediaInput;
  duration?: number;
  ratio?: string;
  resolution?: string;
  generateAudio?: boolean;
  watermark?: boolean;
  other?: Record<string, unknown>;
};

type ProviderTaskData = { [key: string]: unknown };

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: ProviderTaskData) => Promise<void>;
  tool: { fetch: typeof globalThis.fetch; errorMessage?: (value: unknown) => string };
};

const TASK_KIND = "tokenhubViduVideo";
const BASE_URL = "https://tokenhub.tencentmaas.com";
const SUBMIT_URLS = {
  text: BASE_URL + "/v1/wand/vidu/text-to-video",
  image: BASE_URL + "/v1/wand/vidu/image-to-video",
  startEnd: BASE_URL + "/v1/wand/vidu/start-end-to-video",
  reference: BASE_URL + "/v1/wand/vidu/reference-to-video",
};
const TASK_URL_PREFIX = BASE_URL + "/v1/wand/vidu/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 5000;
const MAX_PROMPT_LENGTH = 5000;
const MAX_IMAGE_BASE64_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BASE64_BYTES = 20 * 1024 * 1024;
const ALL_RATIOS = ["16:9", "9:16", "3:4", "4:3", "1:1"];
const ALL_RESOLUTIONS = ["540p", "720p", "1080p"];

type DurationRange = { min: number; max: number };

type ViduSpec = {
  text?: DurationRange;
  image?: DurationRange;
  startEnd?: DurationRange;
  reference?: DurationRange;
  resolutions: string[];
  audio: boolean;
  movement: boolean;
  bgm: boolean;
  referenceImageMax: number;
  referenceVideoMax: number;
};

const MODEL_SPECS: Record<string, ViduSpec> = {
  "vidu-video-q4-preview": {
    image: { min: 3, max: 16 }, reference: { min: 3, max: 16 },
    resolutions: ["540p", "720p", "1080p", "2K", "4K"],
    audio: true, movement: false, bgm: false,
    referenceImageMax: 15, referenceVideoMax: 0,
  },
  "vidu-video-q3": {
    reference: { min: 3, max: 16 },
    resolutions: ALL_RESOLUTIONS,
    audio: true, movement: false, bgm: false,
    referenceImageMax: 7, referenceVideoMax: 0,
  },
  "vidu-video-q3-pro": {
    text: { min: 1, max: 16 }, image: { min: 1, max: 16 }, startEnd: { min: 1, max: 16 },
    resolutions: ALL_RESOLUTIONS,
    audio: true, movement: false, bgm: false,
    referenceImageMax: 0, referenceVideoMax: 0,
  },
  "vidu-video-q3-turbo": {
    text: { min: 1, max: 16 }, image: { min: 1, max: 16 }, startEnd: { min: 1, max: 16 }, reference: { min: 3, max: 16 },
    resolutions: ALL_RESOLUTIONS,
    audio: true, movement: false, bgm: false,
    referenceImageMax: 7, referenceVideoMax: 0,
  },
  "vidu-video-q2": {
    text: { min: 1, max: 10 }, reference: { min: 1, max: 10 },
    resolutions: ALL_RESOLUTIONS,
    audio: false, movement: true, bgm: true,
    referenceImageMax: 7, referenceVideoMax: 0,
  },
  "vidu-video-q2-pro": {
    image: { min: 1, max: 10 }, startEnd: { min: 1, max: 8 }, reference: { min: 0, max: 10 },
    resolutions: ALL_RESOLUTIONS,
    audio: false, movement: true, bgm: true,
    referenceImageMax: 4, referenceVideoMax: 1,
  },
  "vidu-video-q2-turbo": {
    image: { min: 1, max: 10 }, startEnd: { min: 1, max: 8 },
    resolutions: ALL_RESOLUTIONS,
    audio: false, movement: true, bgm: true,
    referenceImageMax: 0, referenceVideoMax: 0,
  },
};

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
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(abortError(signal));
    };
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function readApiKey(ctx: Context): string {
  const key = typeof ctx.config?.apiKey === "string" ? ctx.config.apiKey.trim() : "";
  if (!key) throw new Error("请先在供应商设置中填写 API Key");
  return key;
}

function describeError(data: unknown, raw: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const errorField = obj.error;
    if (typeof errorField === "string" && errorField.trim()) return errorField.trim();
    if (errorField && typeof errorField === "object") {
      const err = errorField as Record<string, unknown>;
      const message = typeof err.message === "string" ? err.message.trim() : "";
      const code = err.code !== undefined && err.code !== null ? String(err.code) : "";
      const parts = [message, code ? `(${code})` : ""].filter((item) => item.length > 0);
      if (parts.length) return parts.join(" ");
    }
    for (const key of ["message", "msg", "ErrMsg", "error_msg"]) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    if (typeof obj.code === "string" && obj.code.trim()) return obj.code.trim();
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "未知错误";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
}

async function fetchWithTimeout(
  ctx: Context,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; text: string }> {
  ensureNotAborted(ctx.signal);
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => {
    controller.abort();
  };
  ctx.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await ctx.tool.fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
    });
    const text = await response.text();
    return { ok: response.ok, status: response.status, text };
  } catch (error) {
    if (ctx.signal?.aborted) throw abortError(ctx.signal);
    if (timedOut) throw new Error(`网络请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    throw error;
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener("abort", onAbort);
  }
}

function resolveViduMedia(input: MediaInput, label: string, kind: "image" | "video"): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是公网可访问的 http/https 地址`);
    }
    return url;
  }
  let mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0].trim().toLowerCase() : "";
  let data = "";
  if (input.type === "base64") {
    if (typeof input.data !== "string" || !input.data.trim()) throw new Error(`${label}内容为空`);
    data = input.data.trim();
    const prefix = /^data:([^;,]+);base64,/i.exec(data);
    if (prefix) {
      if (!mime) mime = prefix[1].trim().toLowerCase();
      data = data.slice(prefix[0].length);
    }
  } else if (input.type === "binary") {
    if (!(input.data instanceof Uint8Array) || input.data.byteLength === 0) throw new Error(`${label}内容为空`);
    data = Buffer.from(input.data).toString("base64");
  } else {
    throw new Error(`${label}来源类型不支持`);
  }
  const approximateBytes = Math.floor((data.length * 3) / 4);
  if (kind === "image") {
    if (mime === "image/jpg" || mime === "image/pjpeg") mime = "image/jpeg";
    if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
      throw new Error(`${label}格式不支持，仅支持 PNG/JPG/JPEG/WEBP`);
    }
    if (approximateBytes > MAX_IMAGE_BASE64_BYTES) throw new Error(`${label}超过 15MB 上限，请压缩图片或改用公网链接`);
    return `data:${mime};base64,${data}`;
  }
  if (mime === "video/mov") mime = "video/quicktime";
  if (mime === "video/avi" || mime === "video/x-msvideo") mime = "video/x-msvideo";
  if (!["video/mp4", "video/quicktime", "video/x-msvideo"].includes(mime)) {
    throw new Error(`${label}格式不支持，仅支持 MP4/AVI/MOV`);
  }
  if (approximateBytes > MAX_VIDEO_BASE64_BYTES) throw new Error(`${label}超过 20MB 上限，请压缩视频或改用公网链接`);
  return `data:${mime};base64,${data}`;
}

function classifyMode(mode: VideoMode | undefined, request: VideoRequest): "text" | "image" | "startEnd" | "reference" {
  if (Array.isArray(mode) || mode === "multiReference") return "reference";
  if (mode === "text") return "text";
  if (mode === "singleImage") return "image";
  if (mode === "startEndRequired" || mode === "endFrameOptional" || mode === "startFrameOptional") return "startEnd";
  const images = request.images ?? [];
  if (request.videos?.length || request.audios?.length) return "reference";
  if ((request.firstFrame && request.lastFrame) || images.length === 2) return "startEnd";
  if (request.firstFrame || request.lastFrame || images.length === 1) return "image";
  if (images.length > 2) return "reference";
  return "text";
}

function normalizeResolution(spec: ViduSpec, value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  const lowered = raw.toLowerCase();
  if (!raw) {
    const fallback = "720p";
    if (spec.resolutions.includes(fallback)) return fallback;
    return spec.resolutions[0];
  }
  const found = spec.resolutions.find((item) => item.toLowerCase() === lowered);
  if (!found) {
    throw new Error(`不支持的分辨率：${raw}，可选：${spec.resolutions.join("、")}`);
  }
  return found;
}

function normalizeDuration(range: DurationRange, value: unknown): number {
  const duration = value === undefined || value === null ? 5 : value;
  if (typeof duration !== "number" || !Number.isInteger(duration)) throw new Error("视频时长必须为整数秒");
  if (duration < range.min || duration > range.max) {
    throw new Error(`当前生成方式视频时长必须为 ${range.min}~${range.max} 的整数秒`);
  }
  return duration;
}

function readOther(request: VideoRequest, allowed: string[]): Record<string, unknown> {
  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error(`不支持的参数：${key}`);
  }
  return other;
}

function buildPayload(modelId: string, spec: ViduSpec, request: VideoRequest): { endpoint: keyof typeof SUBMIT_URLS; payload: Record<string, unknown> } {
  const endpoint = classifyMode(request.mode, request);
  const range =
    endpoint === "text" ? spec.text
      : endpoint === "image" ? spec.image
        : endpoint === "startEnd" ? spec.startEnd
          : spec.reference;
  if (!range) {
    const names: Record<string, string> = { text: "文生视频", image: "图生视频", startEnd: "首尾帧生视频", reference: "参考生视频" };
    throw new Error(`当前模型不支持${names[endpoint]}`);
  }

  const allowed = ["seed"];
  if (spec.audio) allowed.push("audioType");
  if (spec.movement) allowed.push("movementAmplitude");
  if (spec.bgm) allowed.push("bgm");
  const other = readOther(request, allowed);

  let seed: number | undefined;
  if (other.seed !== undefined && other.seed !== null && other.seed !== "") {
    if (typeof other.seed !== "number" || !Number.isInteger(other.seed) || other.seed < 0 || other.seed > 4294967295) {
      throw new Error("随机种子（seed）必须为 0~4294967295 的整数");
    }
    seed = other.seed;
  }
  let audioType = "all";
  if (other.audioType !== undefined && other.audioType !== null && other.audioType !== "") {
    if (typeof other.audioType !== "string" || !["all", "speech_only", "sound_effect_only"].includes(other.audioType)) {
      throw new Error("音频类型（audioType）仅支持 all、speech_only、sound_effect_only");
    }
    audioType = other.audioType;
  }
  let movement: string | undefined;
  if (other.movementAmplitude !== undefined && other.movementAmplitude !== null && other.movementAmplitude !== "") {
    if (typeof other.movementAmplitude !== "string" || !["auto", "small", "medium", "large"].includes(other.movementAmplitude)) {
      throw new Error("运动幅度（movementAmplitude）仅支持 auto、small、medium、large");
    }
    movement = other.movementAmplitude;
  }
  let bgm: boolean | undefined;
  if (other.bgm !== undefined && other.bgm !== null) {
    if (typeof other.bgm !== "boolean") throw new Error("背景音乐（bgm）必须为布尔值");
    bgm = other.bgm;
  }
  if (request.generateAudio !== undefined && request.generateAudio !== null && typeof request.generateAudio !== "boolean") {
    throw new Error("生成音频参数（generateAudio）必须为布尔值");
  }
  if (!spec.audio && request.generateAudio === true) {
    throw new Error("当前模型不支持音视频直出（生成音频）");
  }

  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if ((endpoint === "text" || endpoint === "reference") && !prompt) throw new Error("请填写提示词");
  if (prompt && [...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);

  const duration = normalizeDuration(range, request.duration);
  const resolution = normalizeResolution(spec, request.resolution);
  const payload: Record<string, unknown> = { model: modelId, duration, resolution };
  if (prompt) payload.prompt = prompt;
  if (seed !== undefined) payload.seed = seed;
  if (spec.audio && typeof request.generateAudio === "boolean") {
    payload.audio = request.generateAudio;
    if (request.generateAudio) payload.audio_type = audioType;
  }
  if (spec.movement && movement !== undefined) payload.movement_amplitude = movement;
  if (spec.bgm && bgm !== undefined) payload.bgm = bgm;

  const images = request.images ?? [];
  const videos = request.videos ?? [];
  const audios = request.audios ?? [];
  if (audios.length) throw new Error("Vidu 生视频接口不支持音频参考素材");
  if (videos.length && endpoint !== "reference") throw new Error("当前生成方式不支持参考视频");

  if (endpoint === "text") {
    if (images.length || videos.length || request.firstFrame || request.lastFrame) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    const ratio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : "16:9";
    if (!ALL_RATIOS.includes(ratio)) throw new Error(`不支持的画面比例：${ratio}，可选：${ALL_RATIOS.join("、")}`);
    payload.aspect_ratio = ratio;
    return { endpoint, payload };
  }

  if (endpoint === "image") {
    if (request.lastFrame) throw new Error("单图参考模式不支持尾帧，首尾帧请切换首尾帧模式");
    if (images.length > 1) throw new Error("图生视频仅支持 1 张图片");
    const imageInput = request.firstFrame ?? images[0];
    if (!imageInput) throw new Error("图生视频需要提供 1 张图片");
    payload.images = [resolveViduMedia(imageInput, "输入图片", "image")];
    return { endpoint, payload };
  }

  if (endpoint === "startEnd") {
    let firstFrame = request.firstFrame;
    let lastFrame = request.lastFrame;
    if (images.length) {
      if (firstFrame || lastFrame) throw new Error("首帧/尾帧图片重复传入，请只保留一处");
      if (images.length > 2) throw new Error("首尾帧最多 2 张图片");
      firstFrame = images[0];
      if (images.length === 2) lastFrame = images[1];
    }
    if (request.mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
      throw new Error("首尾帧模式需要同时提供首帧和尾帧图片");
    }
    if (lastFrame && !firstFrame) throw new Error("尾帧必须搭配首帧使用");
    if (!firstFrame) throw new Error("首尾帧生视频需要提供首帧图片");
    if (!lastFrame) throw new Error("首尾帧生视频需要同时提供首帧和尾帧图片");
    payload.images = [
      resolveViduMedia(firstFrame, "首帧图片", "image"),
      resolveViduMedia(lastFrame, "尾帧图片", "image"),
    ];
    return { endpoint, payload };
  }

  // reference
  if (request.firstFrame || request.lastFrame) throw new Error("参考生视频不能同时传入首帧或尾帧图片");
  if (!images.length && !videos.length) throw new Error("参考生视频至少需要 1 张参考图片或 1 段参考视频");
  if (images.length > spec.referenceImageMax) throw new Error(`参考图片最多 ${spec.referenceImageMax} 张`);
  if (videos.length > spec.referenceVideoMax) {
    throw new Error(spec.referenceVideoMax === 0 ? "当前模型不支持参考视频" : `参考视频最多 ${spec.referenceVideoMax} 段`);
  }
  const ratio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : "16:9";
  if (!ALL_RATIOS.includes(ratio)) throw new Error(`不支持的画面比例：${ratio}，可选：${ALL_RATIOS.join("、")}`);
  payload.aspect_ratio = ratio;
  if (images.length) payload.images = images.map((item, index) => resolveViduMedia(item, `参考图${index + 1}`, "image"));
  if (videos.length) payload.videos = videos.map((item, index) => resolveViduMedia(item, `参考视频${index + 1}`, "video"));
  return { endpoint, payload };
}

async function waitForVideo(ctx: Context, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  const url = TASK_URL_PREFIX + encodeURIComponent(taskId);
  while (true) {
    ensureNotAborted(ctx.signal);
    let response: { ok: boolean; status: number; text: string } | null = null;
    let transientMessage = "";
    try {
      response = await fetchWithTimeout(ctx, url, { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } }, QUERY_TIMEOUT_MS);
    } catch (error) {
      if (ctx.signal?.aborted) throw abortError(ctx.signal);
      transientMessage = error instanceof Error ? error.message : String(error);
    }
    if (response) {
      let data: unknown = null;
      try {
        data = JSON.parse(response.text);
      } catch {
        data = null;
      }
      if (!response.ok) {
        const detail = describeError(data, response.text);
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404) {
          throw new Error(`查询任务失败（HTTP ${response.status}）：${detail}`);
        }
        transientMessage = `HTTP ${response.status}：${detail}`;
      } else if (!data || typeof data !== "object") {
        transientMessage = "查询响应格式异常";
      } else {
        const record = data as Record<string, unknown>;
        const state = typeof record.state === "string" ? record.state.toLowerCase() : "";
        if (state === "success" || state === "succeeded") {
          const creations = Array.isArray(record.creations) ? record.creations : [];
          let videoUrl = "";
          for (const item of creations) {
            if (!item || typeof item !== "object") continue;
            const candidate = (item as Record<string, unknown>).url;
            if (typeof candidate === "string" && candidate.trim() && /^https?:\/\//i.test(candidate.trim()) && URL.canParse(candidate.trim())) {
              videoUrl = candidate.trim();
              break;
            }
          }
          if (!videoUrl) throw new Error("视频任务已完成，但响应中没有有效的视频地址");
          ensureNotAborted(ctx.signal);
          return [{ mediaType: "video", type: "url", url: videoUrl }];
        }
        if (state === "failed" || state === "fail") {
          const reason = describeError(record, "");
          const requestId = typeof record.request_id === "string" && record.request_id ? `（request_id: ${record.request_id}）` : "";
          throw Object.assign(new Error(`视频生成失败${reason && reason !== "未知错误" ? "：" + reason : ""}${requestId}`), { code: "MEDIA_TASK_FAILED" });
        }
        if (state === "created" || state === "queueing" || state === "queued" || state === "processing" || state === "running") {
          transientMessage = "";
        } else {
          transientMessage = `任务状态：${String(record.state ?? "未知")}`;
        }
      }
    }
    if (Date.now() >= deadline) {
      throw new Error(`等待视频生成超时，任务可能仍在处理中（任务编号：${taskId}${transientMessage ? "；最近一次查询：" + transientMessage : ""}）`);
    }
    await sleep(POLL_INTERVAL_MS, ctx.signal);
  }
}

export default {
  id: "tokenhubViduVideo",
  label: "腾讯云 TokenHub Vidu 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · Vidu 生视频适配说明

- 提交接口：文生视频 POST /v1/wand/vidu/text-to-video、图生视频 POST /v1/wand/vidu/image-to-video、参考生视频 POST /v1/wand/vidu/reference-to-video、首尾帧 POST /v1/wand/vidu/start-end-to-video。
- 查询接口：GET /v1/wand/vidu/tasks/{task_id}（state：created / queueing / processing / success / failed）。
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）。
- 模型与规格：
  - Vidu-Video-q4-preview：3~16 秒，540p/720p/1080p/2K/4K；图生、参考生（图片最多 15 张），支持音视频直出。
  - Vidu-Video-q3.0（vidu-video-q3）：3~16 秒，540p~1080p；参考生（图片最多 7 张），支持音视频直出。
  - Vidu-Video-q3.0-pro：1~16 秒，540p~1080p；文生、图生、首尾帧，支持音视频直出。
  - Vidu-Video-q3.0-turbo：1~16 秒（参考生 3~16），540p~1080p；文生、图生、首尾帧、参考生（图片最多 7 张），支持音视频直出。
  - Vidu-Video-q2.0：1~10 秒，540p~1080p；文生、参考生（图片最多 7 张），支持运动幅度、背景音乐。
  - Vidu-Video-q2.0-pro：图生 1~10 秒，首尾帧 1~8 秒，参考生 0~10 秒（0 自动），540p~1080p；图生、首尾帧、参考生（图片最多 4 张 + 视频最多 1 段），支持运动幅度、背景音乐。
  - Vidu-Video-q2.0-turbo：图生 1~10 秒，首尾帧 1~8 秒，540p~1080p；图生、首尾帧，支持运动幅度、背景音乐。
- 参数说明：页面「生成音频」开关对应 audio（仅 q3 系列与 q4-preview 支持，开启时附带 audio_type，可选 all / speech_only / sound_effect_only）；seed 随机种子；movementAmplitude 运动幅度（auto/small/medium/large，仅 q2 系列）；bgm 背景音乐（仅 q2 系列）；提示词 ≤5000 字符。
- 输出画幅：文生与参考生支持 aspect_ratio（16:9 / 9:16 / 3:4 / 4:3 / 1:1，默认 16:9）；图生与首尾帧不传比例，跟随输入图片比例。
- 素材说明：图片支持公网 URL 或 Base64（PNG/JPG/JPEG/WEBP，Base64 ≤15MB）；参考视频仅 q2-pro 支持（MP4/AVI/MOV，Base64 ≤20MB）。
- 生成结果为临时视频地址，有效期 12 小时，请及时转存。`,
  rules: [
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off" },
      validate: [{ required: true, message: "请填写 API Key", trigger: "change" }],
    },
  ],
  models: [
    {
      "id": "vidu-video-q4-preview",
      "label": "Vidu-Video-q4-preview",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "audioType",
          "title": "音频类型（开启生成音频时生效）",
          "value": "all",
          "options": [
            { "label": "全部（台词+音效）", "value": "all" },
            { "label": "仅台词", "value": "speech_only" },
            { "label": "仅音效", "value": "sound_effect_only" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          "resolution": ["540p", "720p", "1080p", "2K", "4K"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["singleImage", ["imageReference:15"]]
    },
    {
      "id": "vidu-video-q3",
      "label": "Vidu-Video-q3.0",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "audioType",
          "title": "音频类型（开启生成音频时生效）",
          "value": "all",
          "options": [
            { "label": "全部（台词+音效）", "value": "all" },
            { "label": "仅台词", "value": "speech_only" },
            { "label": "仅音效", "value": "sound_effect_only" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": [["imageReference:7"]]
    },
    {
      "id": "vidu-video-q3-pro",
      "label": "Vidu-Video-q3.0-pro",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "audioType",
          "title": "音频类型（开启生成音频时生效）",
          "value": "all",
          "options": [
            { "label": "全部（台词+音效）", "value": "all" },
            { "label": "仅台词", "value": "speech_only" },
            { "label": "仅音效", "value": "sound_effect_only" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired"]
    },
    {
      "id": "vidu-video-q3-turbo",
      "label": "Vidu-Video-q3.0-turbo",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "audioType",
          "title": "音频类型（开启生成音频时生效）",
          "value": "all",
          "options": [
            { "label": "全部（台词+音效）", "value": "all" },
            { "label": "仅台词", "value": "speech_only" },
            { "label": "仅音效", "value": "sound_effect_only" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7"]]
    },
    {
      "id": "vidu-video-q2",
      "label": "Vidu-Video-q2.0",
      "type": "video",
      "audio": false,
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "movementAmplitude",
          "title": "运动幅度",
          "value": "auto",
          "options": [
            { "label": "自动", "value": "auto" },
            { "label": "小", "value": "small" },
            { "label": "中", "value": "medium" },
            { "label": "大", "value": "large" }
          ]
        },
        { "type": "switch", "field": "bgm", "title": "背景音乐", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["text", ["imageReference:7"]]
    },
    {
      "id": "vidu-video-q2-pro",
      "label": "Vidu-Video-q2.0-pro",
      "type": "video",
      "audio": false,
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "movementAmplitude",
          "title": "运动幅度",
          "value": "auto",
          "options": [
            { "label": "自动", "value": "auto" },
            { "label": "小", "value": "small" },
            { "label": "中", "value": "medium" },
            { "label": "大", "value": "large" }
          ]
        },
        { "type": "switch", "field": "bgm", "title": "背景音乐", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["singleImage", "startEndRequired", ["imageReference:4", "videoReference:1"]]
    },
    {
      "id": "vidu-video-q2-turbo",
      "label": "Vidu-Video-q2.0-turbo",
      "type": "video",
      "audio": false,
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        {
          "type": "select",
          "field": "movementAmplitude",
          "title": "运动幅度",
          "value": "auto",
          "options": [
            { "label": "自动", "value": "auto" },
            { "label": "小", "value": "small" },
            { "label": "中", "value": "medium" },
            { "label": "大", "value": "large" }
          ]
        },
        { "type": "switch", "field": "bgm", "title": "背景音乐", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          "resolution": ["540p", "720p", "1080p"],
          "ratio": ["16:9", "9:16", "3:4", "4:3", "1:1"]
        }
      ],
      "mode": ["singleImage", "startEndRequired"]
    }
  ],
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    if (!request || typeof request.model !== "string") throw new Error("不支持的模型：" + String(request?.model));
    const modelId = request.model;
    const spec = MODEL_SPECS[modelId];
    if (!spec) throw new Error("不支持的模型：" + modelId);
    const built = buildPayload(modelId, spec, request);
    const response = await fetchWithTimeout(
      this,
      SUBMIT_URLS[built.endpoint],
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(built.payload),
      },
      SUBMIT_TIMEOUT_MS,
    );
    let data: unknown = null;
    try {
      data = JSON.parse(response.text);
    } catch {
      data = null;
    }
    if (!response.ok) {
      throw new Error(`提交视频任务失败（HTTP ${response.status}）：${describeError(data, response.text)}`);
    }
    const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const rawId = typeof record.task_id === "string" ? record.task_id.trim() : typeof record.task_id === "number" ? String(record.task_id) : "";
    if (!rawId) throw new Error("接口未返回任务编号：" + describeError(data, response.text));
    await this.saveTaskData?.({ kind: TASK_KIND, model: modelId, taskId: rawId });
    return await waitForVideo(this, apiKey, rawId);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    if (!data || typeof data !== "object") throw new Error("恢复数据无效");
    if (data.kind !== TASK_KIND || typeof data.model !== "string" || !MODEL_SPECS[data.model]) throw new Error("恢复数据无效");
    const taskId = typeof data.taskId === "string" ? data.taskId.trim() : "";
    if (!taskId) throw new Error("恢复数据无效");
    const apiKey = readApiKey(this);
    return await waitForVideo(this, apiKey, taskId);
  },
};
