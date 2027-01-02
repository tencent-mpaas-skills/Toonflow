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

const TASK_KIND = "tokenhubPixverseVideo";
const BASE_URL = "https://tokenhub.tencentmaas.com";
const SUBMIT_URLS = {
  text: BASE_URL + "/v1/wand/pixverse/text-to-video",
  image: BASE_URL + "/v1/wand/pixverse/image-to-video",
  startEnd: BASE_URL + "/v1/wand/pixverse/start-end-to-video",
  reference: BASE_URL + "/v1/wand/pixverse/reference-to-video",
};
const TASK_URL_PREFIX = BASE_URL + "/v1/wand/pixverse/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 4000;
const MAX_PROMPT_LENGTH = 5000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

type PixSpec = {
  minDuration?: number;
  maxDuration?: number;
  fixedDurations?: number[];
  qualities: string[];
  ratios: string[];
  referenceRatios?: string[];
  allowStartEnd: boolean;
  allowReference: boolean;
  referenceImageMax: number;
  referenceVideoMax: number;
  referenceAudioMax: number;
  multiClip: boolean;
  defaultTextRatio: string;
  defaultReferenceRatio: string;
  forbid1080pAt10: boolean;
};

const MODEL_SPECS: Record<string, PixSpec> = {
  "pixverse-video-v7": {
    minDuration: 3, maxDuration: 60,
    qualities: ["480p", "720p", "1080p", "2k"],
    ratios: ["16:9", "4:3", "3:2", "21:9", "1:1", "9:16", "3:4", "2:3"],
    referenceRatios: ["16:9", "4:3", "3:2", "21:9", "1:1", "9:16", "3:4", "2:3", "auto"],
    allowStartEnd: false, allowReference: true,
    referenceImageMax: 30, referenceVideoMax: 5, referenceAudioMax: 5,
    multiClip: true, defaultTextRatio: "9:16", defaultReferenceRatio: "16:9", forbid1080pAt10: false,
  },
  "pixverse-video-v6.0": {
    minDuration: 1, maxDuration: 15,
    qualities: ["360p", "540p", "720p", "1080p"],
    ratios: ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"],
    allowStartEnd: true, allowReference: true,
    referenceImageMax: 7, referenceVideoMax: 5, referenceAudioMax: 0,
    multiClip: true, defaultTextRatio: "9:16", defaultReferenceRatio: "16:9", forbid1080pAt10: false,
  },
  "pixverse-video-v6.0-max": {
    minDuration: 1, maxDuration: 15,
    qualities: ["360p", "540p", "720p", "1080p"],
    ratios: ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"],
    allowStartEnd: false, allowReference: false,
    referenceImageMax: 0, referenceVideoMax: 0, referenceAudioMax: 0,
    multiClip: false, defaultTextRatio: "9:16", defaultReferenceRatio: "16:9", forbid1080pAt10: false,
  },
  "pixverse-video-c1": {
    minDuration: 1, maxDuration: 15,
    qualities: ["360p", "540p", "720p", "1080p"],
    ratios: ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"],
    allowStartEnd: true, allowReference: true,
    referenceImageMax: 7, referenceVideoMax: 0, referenceAudioMax: 0,
    multiClip: false, defaultTextRatio: "9:16", defaultReferenceRatio: "16:9", forbid1080pAt10: false,
  },
  "pixverse-video-v5.6": {
    fixedDurations: [5, 8, 10],
    qualities: ["360p", "540p", "720p", "1080p"],
    ratios: ["16:9", "4:3", "1:1", "3:4", "9:16"],
    allowStartEnd: true, allowReference: true,
    referenceImageMax: 7, referenceVideoMax: 0, referenceAudioMax: 0,
    multiClip: false, defaultTextRatio: "9:16", defaultReferenceRatio: "16:9", forbid1080pAt10: true,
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
    for (const key of ["ErrMsg", "message", "msg", "error_msg"]) {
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

function normalizeMime(kind: "image" | "video" | "audio", rawMime: string): string {
  let mime = rawMime.trim().toLowerCase();
  if (kind === "image") {
    if (mime === "image/jpg" || mime === "image/pjpeg") mime = "image/jpeg";
    if (!["image/jpeg", "image/png", "image/webp", "image/bmp", "image/gif"].includes(mime)) return "";
    return mime;
  }
  if (kind === "video") {
    if (mime === "video/mov") mime = "video/quicktime";
    if (!["video/mp4", "video/quicktime", "video/webm"].includes(mime)) return "";
    return mime;
  }
  if (mime === "audio/mp3" || mime === "audio/x-mp3") mime = "audio/mpeg";
  if (mime === "audio/x-wav" || mime === "audio/wave") mime = "audio/wav";
  if (mime === "audio/x-m4a") mime = "audio/mp4";
  if (!["audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/aac", "audio/ogg"].includes(mime)) return "";
  return mime;
}

function resolveMedia(input: MediaInput, label: string, kind: "image" | "video" | "audio", maxBytes: number): string {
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
  const normalized = normalizeMime(kind, mime);
  if (!normalized) throw new Error(`${label}格式不支持，请检查文件类型`);
  const approximateBytes = Math.floor((data.length * 3) / 4);
  if (approximateBytes > maxBytes) {
    throw new Error(`${label}超过 ${Math.round(maxBytes / (1024 * 1024))}MB 上限，请压缩素材或改用公网链接`);
  }
  return `data:${normalized};base64,${data}`;
}

function classifyMode(mode: VideoMode | undefined, request: VideoRequest): "text" | "singleImage" | "startEnd" | "reference" {
  if (Array.isArray(mode) || mode === "multiReference") return "reference";
  if (mode === "text") return "text";
  if (mode === "singleImage") return "singleImage";
  if (mode === "startEndRequired" || mode === "endFrameOptional" || mode === "startFrameOptional") {
    return "startEnd";
  }
  if (request.videos?.length || request.audios?.length) return "reference";
  if (request.firstFrame && request.lastFrame) return "startEnd";
  if (request.images?.length && request.images.length >= 2) return "startEnd";
  if (request.firstFrame || request.lastFrame || request.images?.length) return "singleImage";
  return "text";
}

function buildPayload(modelId: string, spec: PixSpec, request: VideoRequest): { endpoint: keyof typeof SUBMIT_URLS; payload: Record<string, unknown> } {
  const endpoint = classifyMode(request.mode, request);
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  const images = request.images ?? [];
  const videos = request.videos ?? [];
  const audios = request.audios ?? [];

  const allowed = ["seed"];
  if (spec.multiClip) allowed.push("multiClip");
  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error(`不支持的参数：${key}`);
  }

  let seed: number | undefined;
  if (other.seed !== undefined && other.seed !== null && other.seed !== "") {
    if (typeof other.seed !== "number" || !Number.isInteger(other.seed) || other.seed < 0 || other.seed > 2147483647) {
      throw new Error("随机种子（seed）必须为 0~2147483647 的整数");
    }
    seed = other.seed;
  }
  let multiClip: boolean | undefined;
  if (other.multiClip !== undefined && other.multiClip !== null) {
    if (typeof other.multiClip !== "boolean") throw new Error("多镜头（multiClip）必须为布尔值");
    multiClip = other.multiClip;
  }
  if (multiClip !== undefined && !spec.multiClip) {
    throw new Error("该模型不支持多镜头开关");
  }
  if (multiClip === true && endpoint !== "text" && endpoint !== "singleImage") {
    throw new Error("多镜头仅支持文生视频与图生视频（首尾帧、参考生不支持）");
  }
  if (request.generateAudio !== undefined && request.generateAudio !== null && typeof request.generateAudio !== "boolean") {
    throw new Error("生成音频参数（generateAudio）必须为布尔值");
  }

  const rawQuality = typeof request.resolution === "string" ? request.resolution.trim().toLowerCase() : "";
  const quality = rawQuality || "720p";
  if (!spec.qualities.includes(quality)) {
    throw new Error(`不支持的清晰度：${rawQuality || "(空)"}，可选：${spec.qualities.join("、")}`);
  }
  const duration = request.duration === undefined || request.duration === null ? 5 : request.duration;
  if (typeof duration !== "number" || !Number.isInteger(duration)) throw new Error("视频时长必须为整数秒");
  if (spec.fixedDurations) {
    if (!spec.fixedDurations.includes(duration)) {
      throw new Error(`该模型视频时长仅支持 ${spec.fixedDurations.join(" / ")} 秒`);
    }
  } else if (spec.minDuration !== undefined && spec.maxDuration !== undefined) {
    if (duration < spec.minDuration || duration > spec.maxDuration) {
      throw new Error(`视频时长必须为 ${spec.minDuration}~${spec.maxDuration} 的整数秒`);
    }
  }
  if (spec.forbid1080pAt10 && quality === "1080p" && duration === 10) {
    throw new Error("pixverse-video-v5.6 在 1080p 清晰度下不支持 10 秒，请改用 5/8 秒或降低清晰度");
  }

  if (endpoint === "text") {
    if (images.length || videos.length || audios.length || request.firstFrame || request.lastFrame) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    if (!prompt) throw new Error("请填写提示词");
    if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);
    const ratio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : spec.defaultTextRatio;
    if (!spec.ratios.includes(ratio)) {
      throw new Error(`不支持的画面比例：${ratio}，可选：${spec.ratios.join("、")}`);
    }
    const payload: Record<string, unknown> = { model: modelId, prompt, duration, quality, aspect_ratio: ratio };
    if (seed !== undefined) payload.seed = seed;
    if (typeof request.generateAudio === "boolean") payload.generate_audio_switch = request.generateAudio;
    if (multiClip !== undefined) payload.generate_multi_clip_switch = multiClip;
    return { endpoint, payload };
  }

  if (endpoint === "singleImage") {
    if (!prompt) throw new Error("请填写提示词");
    if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);
    if (videos.length || audios.length) throw new Error("图生视频不支持参考视频或参考音频");
    if (request.lastFrame) throw new Error("单图参考模式不支持尾帧，首尾帧请切换首尾帧模式");
    if (firstOrImagesCount(images, request) > 1) throw new Error("图生视频仅支持 1 张图片");
    const imageInput = request.firstFrame ?? images[0];
    if (!imageInput) throw new Error("图生视频需要提供 1 张图片");
    const payload: Record<string, unknown> = {
      model: modelId,
      prompt,
      img_id: resolveMedia(imageInput, "输入图片", "image", MAX_IMAGE_BYTES),
      duration,
      quality,
    };
    if (seed !== undefined) payload.seed = seed;
    if (typeof request.generateAudio === "boolean") payload.generate_audio_switch = request.generateAudio;
    if (multiClip !== undefined) payload.generate_multi_clip_switch = multiClip;
    return { endpoint, payload };
  }

  if (endpoint === "startEnd") {
    if (!spec.allowStartEnd) throw new Error("当前模型不支持首尾帧生视频");
    if (!prompt) throw new Error("请填写提示词");
    if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);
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
    const payload: Record<string, unknown> = {
      model: modelId,
      prompt,
      first_frame_img: resolveMedia(firstFrame, "首帧图片", "image", MAX_IMAGE_BYTES),
      last_frame_img: resolveMedia(lastFrame, "尾帧图片", "image", MAX_IMAGE_BYTES),
      duration,
      quality,
    };
    if (seed !== undefined) payload.seed = seed;
    if (typeof request.generateAudio === "boolean") payload.generate_audio_switch = request.generateAudio;
    return { endpoint, payload };
  }

  // reference
  if (!spec.allowReference) throw new Error("当前模型不支持参考生视频");
  if (!prompt) throw new Error("请填写提示词");
  if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);
  if (request.firstFrame || request.lastFrame) throw new Error("参考生视频不能同时传入首帧或尾帧图片");
  if (!images.length && !videos.length) throw new Error("参考生视频至少需要 1 张参考图片或 1 段参考视频");
  if (images.length > spec.referenceImageMax) throw new Error(`参考图片最多 ${spec.referenceImageMax} 张`);
  if (videos.length > spec.referenceVideoMax) {
    throw new Error(spec.referenceVideoMax === 0 ? "当前模型不支持参考视频" : `参考视频最多 ${spec.referenceVideoMax} 段`);
  }
  if (audios.length > spec.referenceAudioMax) {
    throw new Error(spec.referenceAudioMax === 0 ? "当前模型不支持参考音频" : `参考音频最多 ${spec.referenceAudioMax} 段`);
  }
  const ratios = spec.referenceRatios ?? spec.ratios;
  const ratio = typeof request.ratio === "string" && request.ratio.trim() ? request.ratio.trim() : spec.defaultReferenceRatio;
  if (!ratios.includes(ratio)) {
    throw new Error(`不支持的画面比例：${ratio}，可选：${ratios.join("、")}`);
  }
  const payload: Record<string, unknown> = { model: modelId, prompt, duration, quality, aspect_ratio: ratio };
  if (images.length) {
    payload.image_references = images.map((item, index) => ({ img_id: resolveMedia(item, `参考图${index + 1}`, "image", MAX_IMAGE_BYTES) }));
  }
  if (videos.length) {
    payload.video_references = videos.map((item, index) => ({ video_url: resolveMedia(item, `参考视频${index + 1}`, "video", MAX_VIDEO_BYTES) }));
  }
  if (audios.length) {
    payload.audio_references = audios.map((item, index) => ({ audio_url: resolveMedia(item, `参考音频${index + 1}`, "audio", MAX_AUDIO_BYTES) }));
  }
  if (typeof request.generateAudio === "boolean") payload.generate_audio_switch = request.generateAudio;
  if (seed !== undefined) payload.seed = seed;
  return { endpoint, payload };
}

function firstOrImagesCount(images: MediaInput[], request: VideoRequest): number {
  return images.length || (request.firstFrame ? 1 : 0);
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
        const errCode = typeof record.ErrCode === "number" ? record.ErrCode : Number(record.ErrCode);
        if (Number.isFinite(errCode) && errCode !== 0) {
          throw new Error(`查询任务失败：${describeError(record, response.text)}`);
        }
        const resp = record.Resp && typeof record.Resp === "object" ? (record.Resp as Record<string, unknown>) : undefined;
        if (!resp) {
          transientMessage = "查询响应缺少任务数据";
        } else {
          const status = typeof resp.status === "number" ? resp.status : Number(resp.status);
          if (status === 1) {
            const videoUrl = typeof resp.url === "string" ? resp.url.trim() : "";
            if (!videoUrl || !/^https?:\/\//i.test(videoUrl) || !URL.canParse(videoUrl)) {
              throw new Error("视频任务已完成，但响应中没有有效的视频地址");
            }
            ensureNotAborted(ctx.signal);
            return [{ mediaType: "video", type: "url", url: videoUrl }];
          }
          if (status === 6) {
            throw Object.assign(new Error("视频任务结果已被删除，请重新发起生成"), { code: "MEDIA_TASK_FAILED" });
          }
          if (status === 7) {
            throw Object.assign(new Error("视频生成失败：内容审核未通过，请调整提示词或图片后重试"), { code: "MEDIA_TASK_FAILED" });
          }
          if (status === 8) {
            throw Object.assign(new Error("视频生成失败：服务端生成出错，请重试"), { code: "MEDIA_TASK_FAILED" });
          }
          if (status === 5) {
            transientMessage = "";
          } else {
            transientMessage = `任务状态：${String(resp.status ?? "未知")}`;
          }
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
  id: "tokenhubPixverseVideo",
  label: "腾讯云 TokenHub PixVerse 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · PixVerse 生视频适配说明

- 提交接口：文生视频 POST /v1/wand/pixverse/text-to-video、图生视频 POST /v1/wand/pixverse/image-to-video、首尾帧 POST /v1/wand/pixverse/start-end-to-video、参考生视频 POST /v1/wand/pixverse/reference-to-video。
- 查询接口：GET /v1/wand/pixverse/tasks/{task_id}（status：1 成功 / 5 生成中 / 6 已删除 / 7 审核失败 / 8 生成失败）。
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）。
- 模型与规格：
  - PixVerse-Video-v7：3~60 秒，480p/720p/1080p/2k，8 种比例（参考生额外支持 auto），文生、图生、参考生（图片最多 30 张、视频最多 5 段、音频最多 5 段），支持多镜头。
  - PixVerse-Video-v6.0：1~15 秒，360p/540p/720p/1080p，8 种比例，文生、图生、首尾帧、参考生（图片最多 7 张、视频最多 5 段），支持多镜头。
  - PixVerse-Video-v6-max（pixverse-video-v6.0-max）：1~15 秒，360p~1080p，仅文生与图生。
  - PixVerse-Video-c1：1~15 秒，360p~1080p，文生、图生、首尾帧、参考生（图片最多 7 张），动态场景推荐。
  - PixVerse-Video-v5.6：5/8/10 秒（1080p 不支持 10 秒），360p~1080p，16:9/4:3/1:1/3:4/9:16，文生、图生、首尾帧、参考生（图片最多 7 张）。
- 参数说明：seed 随机种子（0~2147483647，0 或不传为随机）；multiClip 多镜头开关（仅 v6.0 / v7 的文生与图生支持，对应 generate_multi_clip_switch）；页面「生成音频」开关对应 generate_audio_switch；提示词 ≤5000 字符。
- 输出画幅：文生与参考生支持 aspect_ratio（文生默认 9:16，参考生默认 16:9）；图生与首尾帧不传比例，跟随输入图片比例。
- 素材说明：图片/视频/音频支持公网 URL 或 Base64（图片 <20MB、参考视频 ≤50MB、参考音频 ≤15MB；参考视频仅 v7/v6.0，参考音频仅 v7）。
- 生成结果为临时视频地址，有效期不超过 12 小时，请及时转存。`,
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
      "id": "pixverse-video-v7",
      "label": "PixVerse-Video-v7",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 2147483647, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        { "type": "switch", "field": "multiClip", "title": "多镜头（智能分镜）", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60],
          "resolution": ["480p", "720p", "1080p", "2k"],
          "ratio": ["16:9", "4:3", "3:2", "21:9", "1:1", "9:16", "3:4", "2:3"]
        }
      ],
      "mode": ["text", "singleImage", ["imageReference:30", "videoReference:5", "audioReference:5"]]
    },
    {
      "id": "pixverse-video-v6.0",
      "label": "PixVerse-Video-v6.0",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 2147483647, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        },
        { "type": "switch", "field": "multiClip", "title": "多镜头（智能分镜）", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["360p", "540p", "720p", "1080p"],
          "ratio": ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7", "videoReference:5"]]
    },
    {
      "id": "pixverse-video-v6.0-max",
      "label": "PixVerse-Video-v6-max",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 2147483647, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["360p", "540p", "720p", "1080p"],
          "ratio": ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"]
        }
      ],
      "mode": ["text", "singleImage"]
    },
    {
      "id": "pixverse-video-c1",
      "label": "PixVerse-Video-c1",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 2147483647, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["360p", "540p", "720p", "1080p"],
          "ratio": ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7"]]
    },
    {
      "id": "pixverse-video-v5.6",
      "label": "PixVerse-Video-v5.6",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（0 随机）",
          "props": { "min": 0, "max": 2147483647, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 0 随机" }
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [5, 8],
          "resolution": ["360p", "540p", "720p", "1080p"],
          "ratio": ["16:9", "4:3", "1:1", "3:4", "9:16"]
        },
        {
          "duration": [10],
          "resolution": ["360p", "540p", "720p"],
          "ratio": ["16:9", "4:3", "1:1", "3:4", "9:16"]
        }
      ],
      "mode": ["text", "singleImage", "startEndRequired", ["imageReference:7"]]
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
    const errCode = typeof record.ErrCode === "number" ? record.ErrCode : Number(record.ErrCode);
    if (Number.isFinite(errCode) && errCode !== 0) {
      throw new Error(`提交视频任务失败：${describeError(record, response.text)}`);
    }
    const resp = record.Resp && typeof record.Resp === "object" ? (record.Resp as Record<string, unknown>) : {};
    const rawId = typeof resp.video_id === "string" ? resp.video_id.trim() : typeof resp.id === "string" ? resp.id.trim() : "";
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
