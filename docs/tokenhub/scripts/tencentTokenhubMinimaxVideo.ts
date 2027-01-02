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
  tool: { fetch: typeof globalThis.fetch };
};

const TASK_KIND = "tencentTokenhubMinimaxVideo";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/minimax-video-v2/generation";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/minimax-video-v2/tasks/";
const SUBMIT_TIMEOUT_MS = 180000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 4000;
const MAX_REQUEST_BYTES = 64 * 1024 * 1024;
const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];

type ModelSpec = {
  id: string;
  minDuration: number;
  maxDuration: number;
  resolutions: string[];
  requiresReferenceRatio: boolean;
  supportsExpansion: boolean;
};

const MODEL_SPECS: Record<string, ModelSpec> = {
  "minimax-video-h3": {
    id: "minimax-video-h3",
    minDuration: 4,
    maxDuration: 15,
    resolutions: ["768P", "2K"],
    requiresReferenceRatio: false,
    supportsExpansion: false,
  },
  "minimax-video-h3-highspeed": {
    id: "minimax-video-h3-highspeed",
    minDuration: 4,
    maxDuration: 15,
    resolutions: ["480P", "768P"],
    requiresReferenceRatio: false,
    supportsExpansion: false,
  },
  "minimax-video-h3-lite": {
    id: "minimax-video-h3-lite",
    minDuration: 4,
    maxDuration: 15,
    resolutions: ["480P", "768P"],
    requiresReferenceRatio: true,
    supportsExpansion: false,
  },
  "minimax-video-h3-max": {
    id: "minimax-video-h3-max",
    minDuration: 5,
    maxDuration: 15,
    resolutions: ["480P", "768P"],
    requiresReferenceRatio: false,
    supportsExpansion: true,
  },
};

const IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
  "image/heic": "image/heic",
  "image/heif": "image/heif",
};

const VIDEO_MIMES: Record<string, string> = {
  "video/mp4": "video/mp4",
  "video/quicktime": "video/quicktime",
  "video/mov": "video/quicktime",
};

const AUDIO_MIMES: Record<string, string> = {
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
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
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
    if (typeof obj.msg === "string" && obj.msg.trim()) return obj.msg.trim();
    if (typeof obj.error_msg === "string" && obj.error_msg.trim()) return obj.error_msg.trim();
    const responseField = obj.Response;
    if (responseField && typeof responseField === "object") {
      const inner = (responseField as Record<string, unknown>).Error;
      if (inner && typeof inner === "object") {
        const err = inner as Record<string, unknown>;
        const message = typeof err.Message === "string" ? err.Message.trim() : "";
        const code = typeof err.Code === "string" ? err.Code.trim() : "";
        const parts = [message, code ? `(${code})` : ""].filter((item) => item.length > 0);
        if (parts.length) return parts.join(" ");
      }
    }
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "未知错误";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
}

function formatTaskError(errorField: unknown): string {
  if (errorField && typeof errorField === "object") {
    const err = errorField as Record<string, unknown>;
    const message = typeof err.message === "string" ? err.message.trim() : "";
    const code = err.code !== undefined && err.code !== null ? String(err.code) : "";
    const parts = [code ? `[${code}]` : "", message].filter((item) => item.length > 0);
    return parts.join(" ");
  }
  if (typeof errorField === "string") return errorField.trim();
  return "";
}

function resolveMedia(input: MediaInput, kind: "image" | "video" | "audio", label: string): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是 http/https 公网可访问地址，或改为上传文件`);
    }
    return url;
  }
  const table = kind === "image" ? IMAGE_MIMES : kind === "video" ? VIDEO_MIMES : AUDIO_MIMES;
  const allowedText = kind === "image" ? "JPG/JPEG/PNG/WEBP/HEIC/HEIF" : kind === "video" ? "MP4/MOV" : "WAV/MP3";
  const maxBytes = kind === "image" ? 30 * 1024 * 1024 : kind === "video" ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
  const maxMb = Math.round(maxBytes / (1024 * 1024));
  if (input.type === "base64") {
    if (typeof input.data !== "string" || !input.data) throw new Error(`${label}内容为空`);
    let mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0].trim().toLowerCase() : "";
    let data = input.data.trim();
    const prefix = /^data:([^;,]+);base64,/i.exec(data);
    if (prefix) {
      if (!mime) mime = prefix[1].trim().toLowerCase();
      data = data.slice(prefix[0].length);
    }
    const normalized = table[mime];
    if (!normalized) throw new Error(`${label}格式不支持，仅支持 ${allowedText}`);
    if (!data) throw new Error(`${label}内容为空`);
    const approximateBytes = Math.floor((data.length * 3) / 4);
    if (approximateBytes > maxBytes) throw new Error(`${label}超过 ${maxMb}MB 上限，请改用公网链接`);
    return `data:${normalized};base64,${data}`;
  }
  if (input.type === "binary") {
    const mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0].trim().toLowerCase() : "";
    const normalized = table[mime];
    if (!normalized) throw new Error(`${label}格式不支持，仅支持 ${allowedText}`);
    if (!(input.data instanceof Uint8Array) || input.data.byteLength === 0) throw new Error(`${label}内容为空`);
    if (input.data.byteLength > maxBytes) throw new Error(`${label}超过 ${maxMb}MB 上限，请改用公网链接`);
    return `data:${normalized};base64,${Buffer.from(input.data).toString("base64")}`;
  }
  throw new Error(`${label}来源类型不支持`);
}

function isReferenceModeValue(mode: VideoMode | undefined): boolean {
  if (mode === undefined) return false;
  if (Array.isArray(mode)) {
    return mode.some((item) => typeof item === "string" && item.toLowerCase().includes("reference"));
  }
  return typeof mode === "string" && mode.toLowerCase().includes("reference");
}

function classifyMode(mode: VideoMode | undefined, request: VideoRequest): "text" | "frames" | "reference" {
  if (isReferenceModeValue(mode)) return "reference";
  if (mode === "text") return "text";
  if (
    mode === "singleImage" ||
    mode === "startEndRequired" ||
    mode === "endFrameOptional" ||
    mode === "startFrameOptional"
  ) {
    return "frames";
  }
  if (mode === "multiReference") return "reference";
  if (request.videos?.length || request.audios?.length) return "reference";
  if (request.firstFrame || request.lastFrame) return "frames";
  if (request.images?.length) return "frames";
  return "text";
}

function checkRatio(value: unknown): string {
  if (typeof value !== "string" || !RATIOS.includes(value)) {
    throw new Error(`不支持的画面比例：${String(value)}，可选：${RATIOS.join("、")}`);
  }
  return value;
}

function buildPayload(spec: ModelSpec, request: VideoRequest): Record<string, unknown> {
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写提示词");
  if ([...prompt].length > 7000) throw new Error("提示词最多 7000 个字符");

  if (request.generateAudio !== undefined && request.generateAudio !== false) {
    throw new Error("该接口文档未提供音频开关参数，如需带声音请使用多模态参考生视频并传入参考音频");
  }

  let watermark: boolean | undefined;
  if (request.watermark !== undefined) {
    if (typeof request.watermark !== "boolean") throw new Error("水印参数必须是布尔值");
    watermark = request.watermark;
  }

  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  let expansionMode: string | undefined;
  for (const key of Object.keys(other)) {
    if (key !== "promptExpansionMode") throw new Error(`不支持的参数：${key}`);
  }
  const rawExpansion = other.promptExpansionMode;
  if (rawExpansion !== undefined && rawExpansion !== null && rawExpansion !== "") {
    if (typeof rawExpansion !== "string" || !["disabled", "balanced", "quality"].includes(rawExpansion)) {
      throw new Error("提示词扩写模式仅支持 disabled、balanced、quality");
    }
    if (!spec.supportsExpansion) throw new Error("只有 minimax-video-h3-max 支持提示词扩写模式");
    expansionMode = rawExpansion;
  }

  const duration = request.duration;
  if (typeof duration !== "number" || !Number.isInteger(duration)) throw new Error("请指定视频时长（整数秒）");
  if (duration < spec.minDuration || duration > spec.maxDuration) {
    throw new Error(`${spec.id} 支持的视频时长为 ${spec.minDuration}~${spec.maxDuration} 秒`);
  }

  const resolution = typeof request.resolution === "string" ? request.resolution.trim().toUpperCase() : "";
  if (!resolution) throw new Error(`请指定视频分辨率，可选：${spec.resolutions.join("、")}`);
  if (!spec.resolutions.includes(resolution)) {
    throw new Error(`${spec.id} 不支持分辨率 ${request.resolution}，可选：${spec.resolutions.join("、")}`);
  }

  const kind = classifyMode(request.mode, request);
  const content: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  let ratioToSend: string | undefined;

  if (kind === "text") {
    if (request.images?.length || request.firstFrame || request.lastFrame || request.videos?.length || request.audios?.length) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    if (request.ratio === undefined || request.ratio === null || request.ratio === "") {
      throw new Error(`文生视频必须指定画面比例，可选：${RATIOS.join("、")}`);
    }
    if (request.ratio === "adaptive") {
      throw new Error(`文生视频不支持 adaptive，请指定具体比例：${RATIOS.join("、")}`);
    }
    ratioToSend = checkRatio(request.ratio);
  } else if (kind === "frames") {
    if (request.videos?.length || request.audios?.length) {
      throw new Error("首帧/首尾帧模式不能传入参考视频或参考音频");
    }
    let firstFrame = request.firstFrame;
    const lastFrame = request.lastFrame;
    if (request.images?.length) {
      if (request.images.length > 1) throw new Error("首帧/尾帧请分别传入，最多各 1 张图片");
      if (firstFrame) throw new Error("首帧图片重复传入，请只保留一处");
      firstFrame = request.images[0];
    }
    if (request.mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
      throw new Error("首尾帧模式需要同时提供首帧和尾帧图片");
    }
    if (request.mode === "singleImage" && !firstFrame && !lastFrame) {
      throw new Error("图生视频需要提供首帧图片");
    }
    if (!firstFrame && !lastFrame) throw new Error("图生视频需要提供首帧或尾帧图片");
    if (firstFrame) {
      content.push({
        type: "image_url",
        image_url: { url: resolveMedia(firstFrame, "image", "首帧图片") },
        role: "first_frame",
      });
    }
    if (lastFrame) {
      content.push({
        type: "image_url",
        image_url: { url: resolveMedia(lastFrame, "image", "尾帧图片") },
        role: "last_frame",
      });
    }
    ratioToSend = undefined;
  } else {
    if (request.firstFrame || request.lastFrame) {
      throw new Error("多模态参考生视频不能同时传入首帧或尾帧图片");
    }
    const images = request.images ?? [];
    const videos = request.videos ?? [];
    const audios = request.audios ?? [];
    if (!images.length && !videos.length) {
      throw new Error("多模态参考生视频至少需要 1 张参考图片或 1 段参考视频，不能只输入音频");
    }
    if (images.length > 9) throw new Error("参考图片最多 9 张");
    if (videos.length > 3) throw new Error("参考视频最多 3 段");
    if (audios.length > 3) throw new Error("参考音频最多 3 段");
    if (images.length + videos.length + audios.length > 12) throw new Error("参考素材合计最多 12 个");
    images.forEach((item, index) => {
      content.push({
        type: "image_url",
        image_url: { url: resolveMedia(item, "image", `参考图片${index + 1}`) },
        role: "reference_image",
      });
    });
    videos.forEach((item, index) => {
      content.push({
        type: "video_url",
        video_url: { url: resolveMedia(item, "video", `参考视频${index + 1}`) },
        role: "reference_video",
      });
    });
    audios.forEach((item, index) => {
      content.push({
        type: "audio_url",
        audio_url: { url: resolveMedia(item, "audio", `参考音频${index + 1}`) },
        role: "reference_audio",
      });
    });
    const rawRatio = request.ratio;
    if (rawRatio === undefined || rawRatio === null || rawRatio === "" || rawRatio === "adaptive") {
      if (spec.requiresReferenceRatio) {
        throw new Error(`minimax-video-h3-lite 的多模态参考生视频必须明确指定画面比例，可选：${RATIOS.join("、")}`);
      }
      ratioToSend = undefined;
    } else {
      ratioToSend = checkRatio(rawRatio);
    }
  }

  const payload: Record<string, unknown> = {
    model: spec.id,
    content,
    resolution,
    duration,
  };
  if (ratioToSend !== undefined) payload.ratio = ratioToSend;
  if (watermark !== undefined) payload.aigc_watermark = watermark;
  if (expansionMode !== undefined) payload.extra = { prompt_expansion_mode: expansionMode };
  return payload;
}

async function waitForVideo(ctx: Context, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  const url = TASK_URL_PREFIX + encodeURIComponent(taskId);
  while (true) {
    ensureNotAborted(ctx.signal);
    let response: { ok: boolean; status: number; text: string } | null = null;
    let transientMessage = "";
    try {
      response = await fetchWithTimeout(
        ctx,
        url,
        { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } },
        QUERY_TIMEOUT_MS,
      );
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
        const bodyRecord = data as Record<string, unknown>;
        const taskValue = bodyRecord.task;
        if (!taskValue || typeof taskValue !== "object") {
          transientMessage = "查询响应缺少任务信息";
        } else {
          const task = taskValue as Record<string, unknown>;
          const status = typeof task.status === "string" ? task.status.toLowerCase() : "";
          if (status === "succeeded" || status === "success") {
            const contentValue = task.content;
            const urlValue =
              contentValue && typeof contentValue === "object"
                ? (contentValue as Record<string, unknown>).url
                : undefined;
            if (typeof urlValue !== "string" || !URL.canParse(urlValue) || !/^https?:\/\//i.test(urlValue)) {
              throw new Error("视频任务已完成，但响应中没有有效的视频地址");
            }
            ensureNotAborted(ctx.signal);
            return [{ mediaType: "video", type: "url", url: urlValue }];
          }
          if (status === "failed" || status === "fail") {
            const reason = formatTaskError(task.error);
            const requestId =
              typeof bodyRecord.request_id === "string" && bodyRecord.request_id
                ? `（request_id: ${bodyRecord.request_id}）`
                : "";
            throw Object.assign(new Error(`视频生成失败${reason ? "：" + reason : ""}${requestId}`), {
              code: "MEDIA_TASK_FAILED",
            });
          }
          if (status === "cancelled" || status === "canceled") {
            throw Object.assign(new Error("视频任务已被取消，如需结果请重新提交任务"), {
              code: "MEDIA_TASK_FAILED",
            });
          }
          transientMessage = "";
        }
      }
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `等待视频生成超时，任务可能仍在处理中（任务编号：${taskId}${transientMessage ? "；最近一次查询：" + transientMessage : ""}）`,
      );
    }
    await sleep(POLL_INTERVAL_MS, ctx.signal);
  }
}

export default {
  id: "tencentTokenhubMinimaxVideo",
  label: "腾讯云 TokenHub MiniMax 视频",
  version: "2.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · MiniMax 视频（H3 系列）适配说明

- 提交接口：POST https://tokenhub.tencentmaas.com/v1/wand/minimax-video-v2/generation
- 查询接口：GET https://tokenhub.tencentmaas.com/v1/wand/minimax-video-v2/tasks/{task_id}
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）
- 模型与规格：
  - minimax-video-h3：时长 4~15 秒，分辨率 768P / 2K
  - minimax-video-h3-highspeed：时长 4~15 秒，分辨率 480P / 768P
  - minimax-video-h3-lite：时长 4~15 秒，分辨率 480P / 768P；多模态参考生视频必须明确指定画面比例
  - minimax-video-h3-max：时长 5~15 秒，分辨率 480P / 768P；支持提示词扩写模式
- 支持模式：文生视频、首帧/首尾帧图生视频、多模态参考生视频。
- 多模态参考生视频：参考图片最多 9 张、参考视频最多 3 段、参考音频最多 3 段，合计最多 12 个，且不能只传音频（至少 1 张参考图或 1 段参考视频）。
- 画面比例：文生视频必填且不能为 adaptive；图生视频的画幅由输入图片决定（所选比例会被忽略）；多模态参考生视频默认自动，h3-lite 需显式指定具体比例。
- 素材传参：可以直接传公网可访问的 URL，上传的文件会自动转成 Base64 Data URL；h3 系列请求体总大小上限 64MB，大文件请改用公网链接。
- 参考视频仅支持 MP4 / MOV，单段 2~15 秒、总时长不超过 15 秒、每段不超过 50MB；参考音频仅支持 WAV / MP3，单段 2~15 秒、总时长不超过 15 秒、每段不超过 15MB。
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
      "id": "minimax-video-h3",
      "label": "MiniMax-Video-H3",
      "type": "video",
      "durationResolutionMap": [
        {
          "duration": [
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12,
            13,
            14,
            15
          ],
          "resolution": [
            "768P",
            "2K"
          ],
          "ratio": [
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "3:4",
            "9:16"
          ]
        }
      ],
      "mode": [
        "text",
        "singleImage",
        "startEndRequired",
        [
          "imageReference:9",
          "videoReference:3",
          "audioReference:3"
        ]
      ]
    },
    {
      "id": "minimax-video-h3-highspeed",
      "label": "MiniMax-Video-H3-Highspeed",
      "type": "video",
      "durationResolutionMap": [
        {
          "duration": [
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12,
            13,
            14,
            15
          ],
          "resolution": [
            "480P",
            "768P"
          ],
          "ratio": [
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "3:4",
            "9:16"
          ]
        }
      ],
      "mode": [
        "text",
        "singleImage",
        "startEndRequired",
        [
          "imageReference:9",
          "videoReference:3",
          "audioReference:3"
        ]
      ]
    },
    {
      "id": "minimax-video-h3-lite",
      "label": "MiniMax-Video-H3-Lite",
      "type": "video",
      "durationResolutionMap": [
        {
          "duration": [
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12,
            13,
            14,
            15
          ],
          "resolution": [
            "480P",
            "768P"
          ],
          "ratio": [
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "3:4",
            "9:16"
          ]
        }
      ],
      "mode": [
        "text",
        "singleImage",
        "startEndRequired",
        [
          "imageReference:9",
          "videoReference:3",
          "audioReference:3"
        ]
      ]
    },
    {
      "id": "minimax-video-h3-max",
      "label": "MiniMax-Video-H3-Max",
      "type": "video",
      "rules": [
        {
          "type": "select",
          "field": "promptExpansionMode",
          "title": "提示词扩写模式",
          "value": "balanced",
          "options": [
            {
              "label": "关闭（disabled）",
              "value": "disabled"
            },
            {
              "label": "均衡（balanced）",
              "value": "balanced"
            },
            {
              "label": "质量优先（quality）",
              "value": "quality"
            }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12,
            13,
            14,
            15
          ],
          "resolution": [
            "480P",
            "768P"
          ],
          "ratio": [
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "3:4",
            "9:16"
          ]
        }
      ],
      "mode": [
        "text",
        "singleImage",
        "startEndRequired",
        [
          "imageReference:9",
          "videoReference:3",
          "audioReference:3"
        ]
      ]
    }
  ],
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    const spec = MODEL_SPECS[request?.model];
    if (!spec) throw new Error("不支持的模型：" + String(request?.model));
    const payload = buildPayload(spec, request);
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
      throw new Error("请求体超过 64MB 上限，请把较大的参考素材改用公网链接");
    }
    const response = await fetchWithTimeout(
      this,
      SUBMIT_URL,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body,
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
    const taskId = typeof record.task_id === "string" ? record.task_id.trim() : "";
    if (!taskId) throw new Error("接口未返回任务编号：" + describeError(data, response.text));
    await this.saveTaskData?.({ kind: TASK_KIND, model: spec.id, taskId });
    return await waitForVideo(this, apiKey, taskId);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    if (!data || typeof data !== "object") throw new Error("恢复数据无效");
    const kind = data.kind;
    const taskId = data.taskId;
    const modelId = data.model;
    if (kind !== TASK_KIND) throw new Error("恢复数据无效");
    if (typeof taskId !== "string" || !taskId.trim()) throw new Error("恢复数据无效");
    if (typeof modelId !== "string" || !MODEL_SPECS[modelId]) throw new Error("恢复数据无效");
    const apiKey = readApiKey(this);
    return await waitForVideo(this, apiKey, taskId.trim());
  },
};
