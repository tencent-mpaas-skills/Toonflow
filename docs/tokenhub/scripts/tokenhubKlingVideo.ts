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

const TASK_KIND = "tokenhubKlingVideo";
const BASE_URL = "https://tokenhub.tencentmaas.com";
const SUBMIT_URLS = {
  text: BASE_URL + "/v1/wand/kling/text-to-video",
  image: BASE_URL + "/v1/wand/kling/image-to-video",
  omni: BASE_URL + "/v1/wand/kling/omni-video",
  motion: BASE_URL + "/v1/wand/kling/motion-control",
  effects: BASE_URL + "/v1/wand/kling/effects",
};
const TASK_URL_PREFIX = BASE_URL + "/v1/wand/kling/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 4000;
const IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/png": "image/png",
};
const VIDEO_MIMES: Record<string, string> = {
  "video/mp4": "video/mp4",
  "video/quicktime": "video/quicktime",
  "video/mov": "video/quicktime",
};

type AudioMode = "nativeOff" | "nativeOnly" | "nativeOriginal" | "nativeOriginalOff" | "originalOff";

type KlingSpec = {
  kind: "standard" | "motion" | "effects";
  text: boolean;
  image: boolean;
  omni: boolean;
  imageLast: boolean;
  imageRefer: boolean;
  omniLast: boolean;
  minDuration?: number;
  maxDuration?: number;
  fixedDurations?: number[];
  defaultDuration: number;
  defaultResolution: string;
  resolutions: string[];
  ratiosText?: string[];
  ratiosImageRefer?: string[];
  ratiosOmni?: string[];
  audioMode?: AudioMode;
  audioOnStandard: boolean;
  dynamicRange: boolean;
  multiShot: boolean;
  imageMaxBytes: number;
  imageRefMax: number;
  videoRefMax: number;
  omniImageMax: number;
  omniImageWithVideoMax?: number;
  materialMax?: number;
  promptKind: "v4" | "v3" | "default";
  videoUrlOnly: boolean;
};

const MODEL_SPECS: Record<string, KlingSpec> = {
  "kling-video-v4.5-preview": {
    kind: "standard", text: true, image: true, omni: false, imageLast: true, imageRefer: true, omniLast: false,
    minDuration: 3, maxDuration: 45, defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["480p", "1080p"],
    ratiosText: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    ratiosImageRefer: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 9, videoRefMax: 0, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: false,
  },
  "kling-video-v4-flash": {
    kind: "standard", text: true, image: true, omni: true, imageLast: false, imageRefer: false, omniLast: false,
    minDuration: 3, maxDuration: 20, defaultDuration: 10, defaultResolution: "720p",
    resolutions: ["720p"],
    ratiosText: ["21:9", "16:9", "9:16", "1:1"],
    ratiosOmni: ["21:9", "16:9", "9:16", "1:1", "adaptive"],
    audioMode: "nativeOnly", audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 5, omniImageMax: 10,
    promptKind: "v4", videoUrlOnly: false,
  },
  "kling-video-v4": {
    kind: "standard", text: true, image: true, omni: true, imageLast: true, imageRefer: false, omniLast: true,
    minDuration: 3, maxDuration: 30, defaultDuration: 10, defaultResolution: "1080p",
    resolutions: ["720p", "1080p", "4k"],
    ratiosText: ["21:9", "16:9", "9:16", "1:1"],
    ratiosOmni: ["21:9", "16:9", "9:16", "1:1", "adaptive"],
    audioMode: "nativeOnly", audioOnStandard: false, dynamicRange: true, multiShot: false,
    imageMaxBytes: 30 * 1024 * 1024, imageRefMax: 10, videoRefMax: 5, omniImageMax: 10,
    materialMax: 15, promptKind: "v4", videoUrlOnly: true,
  },
  "kling-video-v3": {
    kind: "standard", text: true, image: true, omni: false, imageLast: true, imageRefer: false, omniLast: false,
    minDuration: 3, maxDuration: 15, defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p", "4k"],
    ratiosText: ["16:9", "9:16", "1:1"],
    audioMode: "nativeOff", audioOnStandard: true, dynamicRange: false, multiShot: true,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 0, omniImageMax: 0,
    promptKind: "v3", videoUrlOnly: false,
  },
  "kling-video-v3-omni": {
    kind: "standard", text: false, image: false, omni: true, imageLast: false, imageRefer: false, omniLast: true,
    minDuration: 3, maxDuration: 15, defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p", "4k"],
    ratiosOmni: ["16:9", "9:16", "1:1"],
    audioMode: "nativeOriginalOff", audioOnStandard: false, dynamicRange: false, multiShot: true,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 1, omniImageMax: 7, omniImageWithVideoMax: 4,
    materialMax: 8, promptKind: "v3", videoUrlOnly: false,
  },
  "kling-video-v3-turbo": {
    kind: "standard", text: true, image: true, omni: false, imageLast: false, imageRefer: false, omniLast: false,
    minDuration: 3, maxDuration: 15, defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p"],
    ratiosText: ["16:9", "9:16", "1:1"],
    audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 0, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: false,
  },
  "kling-video-o1": {
    kind: "standard", text: false, image: false, omni: true, imageLast: false, imageRefer: false, omniLast: true,
    minDuration: 3, maxDuration: 10, defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p"],
    ratiosOmni: ["16:9", "9:16", "1:1"],
    audioMode: "originalOff", audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 1, omniImageMax: 7, omniImageWithVideoMax: 4,
    materialMax: 8, promptKind: "default", videoUrlOnly: false,
  },
  "kling-video-v2.6": {
    kind: "standard", text: true, image: true, omni: false, imageLast: true, imageRefer: false, omniLast: false,
    fixedDurations: [5, 10], defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p"],
    ratiosText: ["16:9", "9:16", "1:1"],
    audioMode: "nativeOff", audioOnStandard: true, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 0, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: false,
  },
  "kling-video-v2.5-turbo": {
    kind: "standard", text: true, image: true, omni: false, imageLast: true, imageRefer: false, omniLast: false,
    fixedDurations: [5, 10], defaultDuration: 5, defaultResolution: "720p",
    resolutions: ["720p", "1080p"],
    ratiosText: ["16:9", "9:16", "1:1"],
    audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 0, videoRefMax: 0, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: false,
  },
  "kling-video-motion-control-v3.0": {
    kind: "motion", text: false, image: false, omni: false, imageLast: false, imageRefer: false, omniLast: false,
    defaultDuration: 5, defaultResolution: "720p", resolutions: ["720p", "1080p"],
    audioMode: "originalOff", audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 1, videoRefMax: 1, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: true,
  },
  "kling-video-motion-control-v2.6": {
    kind: "motion", text: false, image: false, omni: false, imageLast: false, imageRefer: false, omniLast: false,
    defaultDuration: 5, defaultResolution: "720p", resolutions: ["720p", "1080p"],
    audioMode: "originalOff", audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 1, videoRefMax: 1, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: true,
  },
  "kling-video-effects": {
    kind: "effects", text: false, image: false, omni: false, imageLast: false, imageRefer: false, omniLast: false,
    defaultDuration: 5, defaultResolution: "720p", resolutions: ["720p"],
    audioOnStandard: false, dynamicRange: false, multiShot: false,
    imageMaxBytes: 50 * 1024 * 1024, imageRefMax: 10, videoRefMax: 0, omniImageMax: 0,
    promptKind: "default", videoUrlOnly: false,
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

function resolveImageUrl(input: MediaInput, label: string, maxBytes: number): string {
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
  const normalized = IMAGE_MIMES[mime];
  if (!normalized) throw new Error(`${label}格式不支持，仅支持 JPG/JPEG/PNG`);
  const approximateBytes = Math.floor((data.length * 3) / 4);
  if (approximateBytes > maxBytes) {
    throw new Error(`${label}超过 ${Math.round(maxBytes / (1024 * 1024))}MB 上限，请压缩图片或改用公网链接`);
  }
  return `data:${normalized};base64,${data}`;
}

function resolveVideoUrl(input: MediaInput, label: string, urlOnly: boolean): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是公网可访问的 http/https 地址`);
    }
    return url;
  }
  if (urlOnly) throw new Error(`${label}仅支持公网 http/https 链接，暂不支持上传文件或 Base64 内联`);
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
  const normalized = VIDEO_MIMES[mime];
  if (!normalized) throw new Error(`${label}格式不支持，仅支持 MP4/MOV`);
  return `data:${normalized};base64,${data}`;
}

function promptLengthError(spec: KlingSpec, prompt: string): string | undefined {
  if (spec.promptKind === "v4") {
    let ascii = 0;
    let other = 0;
    for (const ch of prompt) {
      if (/[\u0000-\u007f]/.test(ch)) ascii += 1;
      else other += 1;
    }
    if (ascii / 26000 + other / 11000 > 1) {
      return "提示词过长：纯英文不超过 26000 字符、纯非英文不超过 11000 字符，中英混合需满足加权比例不超过 1";
    }
    return undefined;
  }
  const limit = spec.promptKind === "v3" ? 3072 : 2500;
  if ([...prompt].length > limit) return `提示词最多 ${limit} 个字符`;
  return undefined;
}

function normalizeResolution(spec: KlingSpec, value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  const resolution = raw ? raw.toLowerCase() : spec.defaultResolution;
  if (!spec.resolutions.includes(resolution)) {
    throw new Error(`不支持的清晰度：${raw || "(空)"}，可选：${spec.resolutions.join("、")}`);
  }
  return resolution;
}

function normalizeDuration(spec: KlingSpec, value: unknown): number {
  const duration = value === undefined || value === null || value === "" ? spec.defaultDuration : value;
  if (typeof duration !== "number" || !Number.isInteger(duration)) {
    throw new Error("视频时长必须为整数秒");
  }
  if (spec.fixedDurations) {
    if (!spec.fixedDurations.includes(duration)) {
      throw new Error(`该模型视频时长仅支持 ${spec.fixedDurations.join(" / ")} 秒`);
    }
  } else if (spec.minDuration !== undefined && spec.maxDuration !== undefined) {
    if (duration < spec.minDuration || duration > spec.maxDuration) {
      throw new Error(`视频时长必须为 ${spec.minDuration}~${spec.maxDuration} 的整数秒`);
    }
  }
  return duration;
}

function audioValue(spec: KlingSpec, generateAudio: unknown): string | undefined {
  if (!spec.audioMode) return undefined;
  if (typeof generateAudio !== "boolean") return undefined;
  if (spec.audioMode === "nativeOff") return generateAudio ? "native" : "off";
  if (spec.audioMode === "nativeOnly") return generateAudio ? "native" : undefined;
  if (spec.audioMode === "nativeOriginal") return generateAudio ? "native" : "original";
  if (spec.audioMode === "nativeOriginalOff") return generateAudio ? "native" : "off";
  return generateAudio ? "original" : "off";
}

function readOther(request: VideoRequest, allowed: string[]): Record<string, unknown> {
  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error(`不支持的参数：${key}`);
  }
  return other;
}

function buildOptions(other: Record<string, unknown>): Record<string, unknown> | undefined {
  if (typeof other.watermark !== "boolean") return undefined;
  return { watermark_info: { enabled: other.watermark } };
}

function classifyMode(mode: VideoMode | undefined, request: VideoRequest): "text" | "frames" | "reference" {
  if (Array.isArray(mode) || mode === "multiReference") return "reference";
  if (mode === "text") return "text";
  if (mode === "singleImage" || mode === "startEndRequired" || mode === "endFrameOptional" || mode === "startFrameOptional") {
    return "frames";
  }
  if (request.videos?.length || request.audios?.length) return "reference";
  if (request.firstFrame || request.lastFrame) return "frames";
  if (request.images?.length) return "frames";
  return "text";
}

function validateApplyCommonSettings(
  spec: KlingSpec,
  modelId: string,
  settings: Record<string, unknown>,
  resolution: string,
  duration: number,
  other: Record<string, unknown>,
  endpoint: "text" | "image" | "omni" | "motion",
  generateAudio: unknown,
  hasLastFrame: boolean,
  hasVideo: boolean,
): void {
  const supportsAudio = endpoint === "omni" ? Boolean(spec.audioMode) : endpoint === "motion" ? Boolean(spec.audioMode) : spec.audioOnStandard;
  if (!supportsAudio && generateAudio === true && !spec.audioMode) {
    throw new Error("当前模型/生成方式不支持音频开关");
  }
  if (endpoint === "omni" && spec.audioMode) {
    const audio = audioValue(spec, generateAudio);
    if (audio !== undefined) settings.audio = audio;
  } else if ((endpoint === "text" || endpoint === "image") && spec.audioOnStandard && spec.audioMode) {
    const audio = audioValue(spec, generateAudio);
    if (audio !== undefined) settings.audio = audio;
  }
  if (endpoint === "motion" && spec.audioMode) {
    const audio = audioValue(spec, generateAudio);
    if (audio !== undefined) settings.audio = audio;
  }
  if (spec.dynamicRange) {
    const raw = other.dynamicRange;
    if (raw !== undefined && raw !== null && raw !== "") {
      const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!["sdr", "hdr"].includes(value)) throw new Error("动态范围（dynamicRange）仅支持 sdr 或 hdr");
      if (value === "hdr" && !["1080p", "4k"].includes(resolution)) {
        throw new Error("动态范围 hdr 仅支持 1080p 或 4k 清晰度");
      }
      settings.dynamic_range = value;
    }
  }
  if (spec.multiShot) {
    const raw = other.multiShot;
    if (typeof raw === "boolean") settings.multi_shot = raw;
  }
  if (modelId === "kling-video-v2.6") {
    const audio = settings.audio;
    if (audio === "native" && resolution !== "1080p") {
      throw new Error("Kling-Video-V2.6 开启原生音频（native）时仅支持 1080p");
    }
    if (endpoint === "image" && hasLastFrame && resolution !== "720p") {
      throw new Error("Kling-Video-V2.6 使用首尾帧生成时仅支持 720p");
    }
  }
  if (modelId === "kling-video-v2.5-turbo" && endpoint === "image" && hasLastFrame && resolution !== "1080p") {
    throw new Error("Kling-Video-V2.5-turbo 使用首尾帧生成时仅支持 1080p");
  }
}

function buildStandardPayload(modelId: string, spec: KlingSpec, request: VideoRequest): { endpoint: "text" | "image" | "omni"; payload: Record<string, unknown> } {
  const mode = classifyMode(request.mode, request);
  const images = request.images ?? [];
  const videos = request.videos ?? [];
  const audios = request.audios ?? [];
  if (audios.length) throw new Error("Kling 生视频接口不支持音频参考素材");

  if (request.generateAudio === true && !spec.audioMode) throw new Error("当前模型不支持音频开关");
  if (request.generateAudio === true && spec.audioMode && !spec.audioOnStandard && !spec.omni) {
    throw new Error("当前模型/生成方式不支持音频开关");
  }

  let prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  const isEmptyPrompt = !prompt;

  // 判断端点与模式
  let endpoint: "text" | "image" | "omni";
  let reference = false;
  if (mode === "text") {
    if (images.length || videos.length || request.firstFrame || request.lastFrame) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    endpoint = spec.text ? "text" : "omni";
  } else if (mode === "reference") {
    reference = true;
    if (request.firstFrame || request.lastFrame) throw new Error("参考生视频不能同时传入首帧或尾帧图片");
    if (!images.length && !videos.length) throw new Error("参考生视频至少需要 1 张参考图片或 1 段参考视频");
    if (spec.omni) {
      endpoint = "omni";
    } else if (spec.image && spec.imageRefer) {
      endpoint = "image";
    } else {
      throw new Error("当前模型不支持参考生视频");
    }
  } else {
    if (videos.length) {
      if (!spec.omni) throw new Error("当前模型不支持参考视频");
      reference = true;
      endpoint = "omni";
      if (request.firstFrame || request.lastFrame) throw new Error("首帧/尾帧不能与参考视频混用");
    } else {
      if (spec.image) {
        const needLast = Boolean(request.lastFrame) || images.length >= 2;
        if (needLast && !spec.imageLast) {
          if (spec.omni && spec.omniLast) endpoint = "omni";
          else throw new Error("当前模型不支持尾帧");
        } else {
          endpoint = "image";
        }
      } else if (spec.omni) {
        const needLast = Boolean(request.lastFrame) || images.length >= 2;
        if (needLast && !spec.omniLast) throw new Error("当前模型不支持尾帧");
        endpoint = "omni";
      } else {
        throw new Error("当前模型不支持图生视频");
      }
    }
  }

  if (isEmptyPrompt) {
    if (endpoint === "omni" && (mode === "text" || reference || request.images?.length || request.videos?.length)) {
      throw new Error("请填写提示词");
    }
    throw new Error("请填写提示词");
  }
  const promptError = promptLengthError(spec, prompt);
  if (promptError) throw promptError;

  const resolution = normalizeResolution(spec, request.resolution);
  const duration = normalizeDuration(spec, request.duration);
  const allowed = ["watermark"];
  if (spec.dynamicRange) allowed.push("dynamicRange");
  if (spec.multiShot) allowed.push("multiShot");
  const other = readOther(request, allowed);
  const settings: Record<string, unknown> = { resolution, duration };

  if (endpoint === "text") {
    const ratios = spec.ratiosText ?? [];
    const ratio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : ratios.includes("9:16") ? "9:16" : ratios[0];
    if (!ratio || !ratios.includes(ratio)) {
      throw new Error(`不支持的画面比例：${request.ratio ?? "(空)"}，可选：${ratios.join("、")}`);
    }
    settings.aspect_ratio = ratio;
    validateApplyCommonSettings(spec, modelId, settings, resolution, duration, other, "text", request.generateAudio, false, false);
    const options = buildOptions(other);
    return { endpoint, payload: { model: modelId, prompt, settings, ...(options ? { options } : {}) } };
  }

  if (endpoint === "image") {
    const contents: Record<string, unknown>[] = [{ type: "prompt", text: prompt }];
    let hasLastFrame = false;
    if (reference) {
      if (videos.length || request.firstFrame || request.lastFrame) throw new Error("参考图模式不能传入首帧/尾帧或参考视频");
      if (!images.length) throw new Error("参考图模式至少需要 1 张参考图片");
      if (images.length > spec.imageRefMax) throw new Error(`参考图片最多 ${spec.imageRefMax} 张`);
      images.forEach((item, index) => {
        contents.push({ type: "refer_image", url: resolveImageUrl(item, `参考图${index + 1}`, spec.imageMaxBytes), id: `image_${index + 1}` });
      });
      const rawRatio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : "16:9";
      const ratios = spec.ratiosImageRefer ?? [];
      if (!ratios.includes(rawRatio)) throw new Error(`不支持的画面比例：${rawRatio}，可选：${ratios.join("、")}`);
      settings.aspect_ratio = rawRatio;
    } else {
      let firstFrame = request.firstFrame;
      let lastFrame = request.lastFrame;
      if (images.length) {
        if (firstFrame || lastFrame) throw new Error("首帧/尾帧图片重复传入，请只保留一处");
        if (images.length > 2) throw new Error("首帧/尾帧最多各 1 张图片");
        firstFrame = images[0];
        if (images.length === 2) lastFrame = images[1];
      }
      if (request.mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
        throw new Error("首尾帧模式需要同时提供首帧和尾帧图片");
      }
      if (lastFrame && !firstFrame) throw new Error("尾帧必须搭配首帧使用");
      if (!firstFrame && !lastFrame) throw new Error("图生视频需要提供首帧图片");
      if (lastFrame && !spec.imageLast) throw new Error("当前模型不支持尾帧");
      if (firstFrame) {
        contents.push({ type: "first_frame", url: resolveImageUrl(firstFrame, "首帧图片", spec.imageMaxBytes) });
      }
      if (lastFrame) {
        hasLastFrame = true;
        contents.push({ type: "last_frame", url: resolveImageUrl(lastFrame, "尾帧图片", spec.imageMaxBytes) });
      }
    }
    validateApplyCommonSettings(spec, modelId, settings, resolution, duration, other, "image", request.generateAudio, hasLastFrame, false);
    const options = buildOptions(other);
    return { endpoint, payload: { model: modelId, contents, settings, ...(options ? { options } : {}) } };
  }

  // omni endpoint
  const contents: Record<string, unknown>[] = [{ type: "prompt", text: prompt }];
  let hasLastFrame = false;
  let hasVideoRef = false;
  if (reference) {
    if (spec.omniImageMax && images.length > spec.omniImageMax) throw new Error(`参考图片最多 ${spec.omniImageMax} 张`);
    if (spec.videoRefMax !== undefined && videos.length > spec.videoRefMax) {
      throw new Error(`参考视频最多 ${spec.videoRefMax} 段`);
    }
    if (videos.length && spec.omniImageWithVideoMax !== undefined && images.length > spec.omniImageWithVideoMax) {
      throw new Error(`包含参考视频时参考图片最多 ${spec.omniImageWithVideoMax} 张`);
    }
    if (spec.materialMax !== undefined && images.length + videos.length > spec.materialMax) {
      throw new Error(`参考素材合计最多 ${spec.materialMax} 个`);
    }
    images.forEach((item, index) => {
      contents.push({ type: "refer_image", url: resolveImageUrl(item, `参考图${index + 1}`, spec.imageMaxBytes) });
    });
    videos.forEach((item, index) => {
      hasVideoRef = true;
      contents.push({ type: "feature_video", url: resolveVideoUrl(item, `参考视频${index + 1}`, spec.videoUrlOnly) });
    });
  } else {
    if (videos.length) throw new Error("首帧/首尾帧模式不能传入参考视频");
    let firstFrame = request.firstFrame;
    let lastFrame = request.lastFrame;
    if (images.length) {
      if (firstFrame || lastFrame) throw new Error("首帧/尾帧图片重复传入，请只保留一处");
      if (images.length > 2) throw new Error("首帧/尾帧最多各 1 张图片");
      firstFrame = images[0];
      if (images.length === 2) lastFrame = images[1];
    }
    if (request.mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
      throw new Error("首尾帧模式需要同时提供首帧和尾帧图片");
    }
    if (lastFrame && !firstFrame) throw new Error("尾帧必须搭配首帧使用");
    if (!firstFrame && !lastFrame && mode !== "text") throw new Error("图生视频需要提供首帧图片");
    if (lastFrame && !spec.omniLast) throw new Error("当前模型不支持尾帧");
    if (firstFrame) contents.push({ type: "first_frame", url: resolveImageUrl(firstFrame, "首帧图片", spec.imageMaxBytes) });
    if (lastFrame) {
      hasLastFrame = true;
      contents.push({ type: "last_frame", url: resolveImageUrl(lastFrame, "尾帧图片", spec.imageMaxBytes) });
    }
    if (modelId === "kling-video-o1" && firstFrame && !lastFrame) {
      if (duration !== 5 && duration !== 10) {
        throw new Error("Kling-Video-O1 仅用首帧且无其他参考时仅支持 5 或 10 秒");
      }
    }
  }
  if (modelId === "kling-video-o1" && (hasLastFrame || reference) && images.length && request.lastFrame) {
    // 仅首帧/首尾帧时不可与参考素材混用，本分支不会同时成立
  }
  const ratios = spec.ratiosOmni ?? [];
  const rawRatio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : ratios.includes("adaptive") ? "adaptive" : "16:9";
  if (!ratios.includes(rawRatio)) {
    throw new Error(`不支持的画面比例：${rawRatio}，可选：${ratios.join("、")}`);
  }
  settings.aspect_ratio = rawRatio;
  validateApplyCommonSettings(spec, modelId, settings, resolution, duration, other, "omni", request.generateAudio, hasLastFrame, hasVideoRef);
  if (modelId === "kling-video-v3-omni" && hasVideoRef) {
    settings.audio = "off";
    settings.multi_shot = true;
  }
  const options = buildOptions(other);
  return { endpoint, payload: { model: modelId, contents, settings, ...(options ? { options } : {}) } };
}

function buildMotionPayload(modelId: string, spec: KlingSpec, request: VideoRequest): Record<string, unknown> {
  if (!Array.isArray(request.mode) && request.mode === "text") throw new Error("动作控制需要同时提供形象参考图和动作参考视频");
  if (request.audios?.length) throw new Error("动作控制不支持参考音频");
  if (request.lastFrame) throw new Error("动作控制不支持尾帧图片");
  const images = request.images ?? [];
  const videos = request.videos ?? [];
  const imageInput = images[0] ?? request.firstFrame;
  const videoInput = videos[0];
  if (images.length > 1) throw new Error("形象参考图仅支持 1 张");
  if (videos.length > 1) throw new Error("动作参考视频仅支持 1 个");
  if (!imageInput) throw new Error("请提供 1 张形象参考图");
  if (!videoInput) throw new Error("请提供 1 段动作参考视频");
  const other = readOther(request, ["watermark", "characterOrientation"]);
  if (request.generateAudio !== undefined && request.generateAudio !== null && typeof request.generateAudio !== "boolean") {
    throw new Error("生成音频参数必须为布尔值");
  }
  let orientation = "image";
  if (other.characterOrientation !== undefined && other.characterOrientation !== null && other.characterOrientation !== "") {
    if (typeof other.characterOrientation !== "string" || !["image", "video"].includes(other.characterOrientation)) {
      throw new Error("人物朝向（characterOrientation）仅支持 image 或 video");
    }
    orientation = other.characterOrientation;
  }
  const settings: Record<string, unknown> = { character_orientation: orientation };
  if (typeof request.resolution === "string" && request.resolution.trim()) {
    const resolution = request.resolution.trim().toLowerCase();
    if (!spec.resolutions.includes(resolution)) {
      throw new Error(`不支持的清晰度：${request.resolution}，可选：${spec.resolutions.join("、")}`);
    }
    settings.resolution = resolution;
  }
  if (typeof request.generateAudio === "boolean") {
    settings.audio = request.generateAudio ? "original" : "off";
  }
  const contents: Record<string, unknown>[] = [];
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (prompt) {
    if ([...prompt].length > 2500) throw new Error("提示词最多 2500 个字符");
    contents.push({ type: "prompt", text: prompt });
  }
  contents.push({ type: "image", url: resolveImageUrl(imageInput, "形象参考图", spec.imageMaxBytes) });
  contents.push({ type: "video", url: resolveVideoUrl(videoInput, "动作参考视频", true) });
  const options = buildOptions(other);
  return { model: modelId, contents, settings, ...(options ? { options } : {}) };
}

function buildEffectsPayload(modelId: string, spec: KlingSpec, request: VideoRequest): Record<string, unknown> {
  if (request.videos?.length || request.audios?.length || request.lastFrame) {
    throw new Error("视频特效仅支持输入图片");
  }
  const images = request.images && request.images.length ? request.images : request.firstFrame ? [request.firstFrame] : [];
  if (!images.length) throw new Error("视频特效至少需要 1 张图片");
  if (images.length > spec.imageRefMax) throw new Error(`视频特效最多支持 ${spec.imageRefMax} 张图片`);
  const other = readOther(request, ["effectScene"]);
  const scene = typeof other.effectScene === "string" ? other.effectScene.trim() : "";
  const ALLOWED_SCENES = ["color_mixing", "melt", "crush", "implode", "dissolve"];
  if (!scene) throw new Error("请选择特效场景（effectScene）");
  if (!ALLOWED_SCENES.includes(scene)) {
    throw new Error(`特效场景（effectScene）仅支持 ${ALLOWED_SCENES.join(" / ")}`);
  }
  const urls = images.map((item, index) => resolveImageUrl(item, `参考图片${index + 1}`, spec.imageMaxBytes));
  const input = urls.length === 1 ? { image: urls[0] } : { images: urls };
  return { model: modelId, effect_scene: scene, input };
}

function findVideoUrl(value: unknown, depth = 0): string | undefined {
  if (depth > 6 || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const text = value.trim();
    if (/^https?:\/\//i.test(text) && URL.canParse(text) && /\.(?:mp4|mov|webm|m4v)(?:\?|$)/i.test(text)) return text;
    return undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideoUrl(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of ["videos", "outputs", "task_result"]) {
      if (obj[key] !== undefined) {
        const found = findVideoUrl(obj[key], depth + 1);
        if (found) return found;
      }
    }
    for (const key of ["url", "video_url", "videoUrl"]) {
      const found = findVideoUrl(obj[key], depth + 1);
      if (found) return found;
    }
    for (const [key, item] of Object.entries(obj)) {
      if (["videos", "outputs", "task_result", "url", "video_url", "videoUrl"].includes(key)) continue;
      const found = findVideoUrl(item, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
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
      const parsedRecord = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      const legacyData =
        parsedRecord && parsedRecord.data && typeof parsedRecord.data === "object" && !Array.isArray(parsedRecord.data)
          ? (parsedRecord.data as Record<string, unknown>)
          : undefined;
      if (!response.ok && !(legacyData && typeof legacyData.task_status === "string" && parsedRecord && parsedRecord.code === 0)) {
        const detail = describeError(data, response.text);
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404) {
          throw new Error(`查询任务失败（HTTP ${response.status}）：${detail}`);
        }
        transientMessage = `HTTP ${response.status}：${detail}`;
      } else if (!parsedRecord) {
        transientMessage = "查询响应格式异常";
      } else if (legacyData && typeof legacyData.task_status === "string") {
        const record = parsedRecord;
        const legacyStatus = legacyData.task_status.toLowerCase();
        if (legacyStatus === "succeed" || legacyStatus === "succeeded" || legacyStatus === "success") {
          const found = findVideoUrl(legacyData.task_result) ?? findVideoUrl(legacyData);
          if (!found) throw new Error("视频任务已完成，但响应中没有有效的视频地址");
          ensureNotAborted(ctx.signal);
          return [{ mediaType: "video", type: "url", url: found }];
        }
        if (legacyStatus === "failed" || legacyStatus === "fail") {
          const msg = typeof legacyData.task_status_msg === "string" ? legacyData.task_status_msg.trim() : "";
          const reason = msg || describeError(record, response.text);
          const requestId = typeof record.request_id === "string" && record.request_id ? `（request_id: ${record.request_id}）` : "";
          throw Object.assign(new Error(`视频生成失败${reason ? "：" + reason : ""}${requestId}`), { code: "MEDIA_TASK_FAILED" });
        }
        if (legacyStatus === "submitted" || legacyStatus === "processing" || legacyStatus === "running" || legacyStatus === "queued") {
          transientMessage = "";
        } else {
          transientMessage = `任务状态：${String(legacyData.task_status)}`;
        }
      } else {
        const record = parsedRecord;
        if (typeof record.code === "number" && record.code !== 0) {
          throw new Error(`查询任务失败：${describeError(record, response.text)}`);
        }
        const list = Array.isArray(record.data) ? record.data : [];
        const item = (list.find((entry) => entry && typeof entry === "object" && (entry as Record<string, unknown>).id === taskId) ??
          list[0]) as Record<string, unknown> | undefined;
        if (!item) {
          transientMessage = "查询响应缺少任务数据";
        } else {
          const status = typeof item.status === "string" ? item.status.toLowerCase() : "";
          if (status === "succeeded" || status === "success") {
            const outputs = Array.isArray(item.outputs) ? item.outputs : [];
            let videoUrl = "";
            for (const output of outputs) {
              if (!output || typeof output !== "object") continue;
              const candidate = (output as Record<string, unknown>).url;
              if (typeof candidate === "string" && candidate.trim() && /^https?:\/\//i.test(candidate.trim()) && URL.canParse(candidate.trim())) {
                videoUrl = candidate.trim();
                break;
              }
            }
            if (!videoUrl) throw new Error("视频任务已完成，但响应中没有有效的视频地址");
            ensureNotAborted(ctx.signal);
            return [{ mediaType: "video", type: "url", url: videoUrl }];
          }
          if (status === "failed" || status === "fail") {
            const reason = typeof item.message === "string" && item.message.trim() ? item.message.trim() : describeError(record, response.text);
            const requestId = typeof record.request_id === "string" && record.request_id ? `（request_id: ${record.request_id}）` : "";
            throw Object.assign(new Error(`视频生成失败${reason ? "：" + reason : ""}${requestId}`), { code: "MEDIA_TASK_FAILED" });
          }
          if (status === "cancelled" || status === "canceled") {
            throw Object.assign(new Error("视频任务已被取消，如需结果请重新提交任务"), { code: "MEDIA_TASK_FAILED" });
          }
          transientMessage = "";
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
  id: "tokenhubKlingVideo",
  label: "腾讯云 TokenHub 可灵 Kling 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · 可灵 Kling 生视频适配说明

- 接口：文生视频 POST /v1/wand/kling/text-to-video、图生视频 POST /v1/wand/kling/image-to-video、全能视频生成 POST /v1/wand/kling/omni-video、动作控制 POST /v1/wand/kling/motion-control、视频特效 POST /v1/wand/kling/effects；查询任务 GET /v1/wand/kling/tasks/{task_id}。
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）。
- 模型与规格：按模型分别配置时长、清晰度、画面比例与支持模式：
  - Kling-Video-v4.5-preview：3~45 秒，480p/1080p，21:9/16:9/4:3/1:1/3:4/9:16，文生、首帧/首尾帧、参考图（refer_image，提示词用 @image_1 引用）。
  - Kling-Video-v4：3~30 秒，720p/1080p/4k，21:9/16:9/9:16/1:1（全能另支持 adaptive），文生、首帧/首尾帧、全能参考（图片/视频），支持动态范围 dynamicRange（HDR 仅 1080p/4k）；全能音频固定 native。
  - Kling-Video-v4-flash：3~20 秒，720p，文生、首帧图生、全能参考（图片/视频），无尾帧；全能音频固定 native。
  - Kling-Video-V3：3~15 秒，720p/1080p/4k，16:9/9:16/1:1，文生、首帧/首尾帧，支持多镜头 multiShot 与原生音频。
  - Kling-Video-V3-omni：3~15 秒，720p/1080p/4k，全能参考（图片/视频，带视频时图片最多 4 张、无视频时最多 7 张），支持多镜头与音频（参考视频时自动使用 off 关闭音频并开启多镜头）。
  - Kling-Video-V3-turbo：3~15 秒，720p/1080p，文生、单首帧。
  - Kling-Video-O1：3~10 秒，720p/1080p，全能参考（图片/视频），仅首帧且无其他参考时仅支持 5/10 秒。
  - Kling-Video-V2.6：5/10 秒，720p/1080p，文生、首帧/首尾帧，支持原生音频（native 时仅 1080p，首尾帧时仅 720p）。
  - Kling-Video-V2.5-turbo：5/10 秒，720p/1080p，文生、首帧/首尾帧（首尾帧仅 1080p）。
  - Kling-Video-Motion-Control-V3.0 / V2.6：动作控制（1 张形象参考图 + 1 段动作参考视频），时长跟随参考视频，清晰度 720p/1080p，人物朝向 characterOrientation 可选 image/video，音频 original/off；页面时长仅作占位不生效。
  - Kling-Video-effects：视频特效（5 秒 720p），输入 1 张或多张图片并选择特效场景 effectScene（color_mixing / melt / crush / implode / dissolve）。
- 通用选项：watermark 水印开关对应 options.watermark_info.enabled；音频开关对应 settings.audio（native/off、original/off 等）。V4/V4-Flash 音频固定 native，V3/V3-omni/V2.6/O1 与动作控制支持开关自动映射。
- 素材说明：图片支持公网 URL 或 Base64（JPG/JPEG/PNG，宽高≥300px，v4 单张≤30MB，其余≤50MB）；参考视频按模型支持 URL（v4 仅 URL，MP4/MOV）。
- 生成结果为临时视频地址，请及时下载转存。`,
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
      "id": "kling-video-v4.5-preview",
      "label": "Kling-Video-v4.5-preview",
      "type": "video",
      "audio": false,
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45],
          "resolution": ["480p", "1080p"],
          "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:9"]]
    },
    {
      "id": "kling-video-v4-flash",
      "label": "Kling-Video-v4-flash",
      "type": "video",
      "audio": true,
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
          "resolution": ["720p"],
          "ratio": ["21:9", "16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", ["imageReference:10", "videoReference:5"]]
    },
    {
      "id": "kling-video-v4",
      "label": "Kling-Video-v4",
      "type": "video",
      "audio": true,
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false },
        {
          "type": "select",
          "field": "dynamicRange",
          "title": "动态范围",
          "value": "sdr",
          "options": [
            { "label": "SDR", "value": "sdr" },
            { "label": "HDR（仅 1080p/4k）", "value": "hdr" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
          "resolution": ["720p", "1080p", "4k"],
          "ratio": ["21:9", "16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:10", "videoReference:5"]]
    },
    {
      "id": "kling-video-v3",
      "label": "Kling-Video-V3",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false },
        { "type": "switch", "field": "multiShot", "title": "多镜头（multi_shot）", "value": true }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["720p", "1080p", "4k"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired"]
    },
    {
      "id": "kling-video-v3-omni",
      "label": "Kling-Video-V3-omni",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false },
        { "type": "switch", "field": "multiShot", "title": "多镜头（multi_shot）", "value": true }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["720p", "1080p", "4k"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7", "videoReference:1"]]
    },
    {
      "id": "kling-video-v3-turbo",
      "label": "Kling-Video-V3-turbo",
      "type": "video",
      "audio": false,
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage"]
    },
    {
      "id": "kling-video-o1",
      "label": "Kling-Video-O1",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7", "videoReference:1"]]
    },
    {
      "id": "kling-video-v2.6",
      "label": "Kling-Video-V2.6",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [5, 10],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired"]
    },
    {
      "id": "kling-video-v2.5-turbo",
      "label": "Kling-Video-V2.5-turbo",
      "type": "video",
      "audio": false,
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [5, 10],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired"]
    },
    {
      "id": "kling-video-motion-control-v3.0",
      "label": "Kling-Video-Motion-Control-V3.0",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false },
        {
          "type": "select",
          "field": "characterOrientation",
          "title": "人物朝向",
          "value": "image",
          "options": [
            { "label": "与形象参考图一致（image，参考视频最长 10 秒）", "value": "image" },
            { "label": "与动作参考视频一致（video，参考视频最长 30 秒）", "value": "video" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [5],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1", "4:3", "3:4"]
        }
      ],
      "mode": [["imageReference:1", "videoReference:1"]]
    },
    {
      "id": "kling-video-motion-control-v2.6",
      "label": "Kling-Video-Motion-Control-V2.6",
      "type": "video",
      "audio": "optional",
      "rules": [
        { "type": "switch", "field": "watermark", "title": "水印", "value": false },
        {
          "type": "select",
          "field": "characterOrientation",
          "title": "人物朝向",
          "value": "image",
          "options": [
            { "label": "与形象参考图一致（image，参考视频最长 10 秒）", "value": "image" },
            { "label": "与动作参考视频一致（video，参考视频最长 30 秒）", "value": "video" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [5],
          "resolution": ["720p", "1080p"],
          "ratio": ["16:9", "9:16", "1:1", "4:3", "3:4"]
        }
      ],
      "mode": [["imageReference:1", "videoReference:1"]]
    },
    {
      "id": "kling-video-effects",
      "label": "Kling-Video-effects",
      "type": "video",
      "audio": false,
      "rules": [
        {
          "type": "select",
          "field": "effectScene",
          "title": "特效场景",
          "value": "color_mixing",
          "options": [
            { "label": "混色融合（color_mixing）", "value": "color_mixing" },
            { "label": "融化（melt）", "value": "melt" },
            { "label": "粉碎（crush）", "value": "crush" },
            { "label": "塌缩（implode）", "value": "implode" },
            { "label": "溶解（dissolve）", "value": "dissolve" }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [5],
          "resolution": ["720p"],
          "ratio": ["16:9"]
        }
      ],
      "mode": ["singleImage", ["imageReference:10"]]
    }
  ],
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    if (!request || typeof request.model !== "string") throw new Error("不支持的模型：" + String(request?.model));
    const modelId = request.model;
    const spec = MODEL_SPECS[modelId];
    if (!spec) throw new Error("不支持的模型：" + modelId);

    let submitUrl = "";
    let payload: Record<string, unknown>;
    if (spec.kind === "motion") {
      submitUrl = SUBMIT_URLS.motion;
      payload = buildMotionPayload(modelId, spec, request);
    } else if (spec.kind === "effects") {
      submitUrl = SUBMIT_URLS.effects;
      payload = buildEffectsPayload(modelId, spec, request);
    } else {
      const built = buildStandardPayload(modelId, spec, request);
      submitUrl = SUBMIT_URLS[built.endpoint];
      payload = built.payload;
    }

    const response = await fetchWithTimeout(
      this,
      submitUrl,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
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
    if (typeof record.code === "number" && record.code !== 0) {
      throw new Error(`提交视频任务失败：${describeError(record, response.text)}`);
    }
    const taskData = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : record;
    const rawId =
      typeof taskData.id === "string" ? taskData.id.trim()
        : typeof taskData.task_id === "string" ? taskData.task_id.trim()
          : typeof taskData.id === "number" ? String(taskData.id)
            : typeof taskData.task_id === "number" ? String(taskData.task_id)
              : "";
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
