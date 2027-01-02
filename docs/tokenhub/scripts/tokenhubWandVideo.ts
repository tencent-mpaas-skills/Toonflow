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

const TASK_KIND = "tokenhubWandVideo";
const MODEL_ID = "wand-vega-video-1.0-lite";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/vega-videos/tasks";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/vega-videos/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 4000;
const RESOLUTIONS = ["768P", "1080P", "2K", "4K"];
const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"];
const MAX_PROMPT_LENGTH = 5000;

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

// ACT: 文档说明素材暂不支持 Base64 内联，这里只接受公网可访问的 http/https 链接。
function resolveMediaUrl(input: MediaInput, label: string): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是 http/https 公网可访问地址`);
    }
    return url;
  }
  if (input.type === "base64" || input.type === "binary") {
    throw new Error(`${label}暂不支持 Base64 内联，请使用公网可访问的 http/https 链接`);
  }
  throw new Error(`${label}来源类型不支持`);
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

function normalizeResolution(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error("分辨率参数（resolution）必须为字符串");
  const upper = value.trim().toUpperCase();
  if (!RESOLUTIONS.includes(upper)) {
    throw new Error(`不支持的分辨率：${value}，可选：${RESOLUTIONS.join("、")}`);
  }
  return upper;
}

function normalizeRatio(value: unknown, allowAdaptive: boolean): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error("画面比例参数（ratio）必须为字符串");
  const ratio = value.trim();
  if (ratio === "adaptive") {
    if (allowAdaptive) return "adaptive";
    throw new Error("文生视频不支持 adaptive，请选择具体比例：" + RATIOS.filter((item) => item !== "adaptive").join("、"));
  }
  if (!RATIOS.includes(ratio)) {
    throw new Error(`不支持的画面比例：${value}，可选：${allowAdaptive ? RATIOS.join("、") : RATIOS.filter((item) => item !== "adaptive").join("、")}`);
  }
  return ratio;
}

function buildPayload(request: VideoRequest): Record<string, unknown> {
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写提示词");
  if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);

  if (request.generateAudio !== undefined && request.generateAudio !== false) {
    throw new Error("该接口文档未提供音频开关参数");
  }

  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (key !== "returnLastFrame") throw new Error(`不支持的参数：${key}`);
  }
  let returnLastFrame = false;
  if (other.returnLastFrame !== undefined && other.returnLastFrame !== null) {
    if (typeof other.returnLastFrame !== "boolean") throw new Error("返回尾帧图片参数（returnLastFrame）必须为布尔值");
    returnLastFrame = other.returnLastFrame;
  }

  const duration = request.duration === undefined || request.duration === null ? 5 : request.duration;
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 4 || duration > 15) {
    throw new Error("视频时长必须为 4~15 的整数秒");
  }
  const resolution = normalizeResolution(request.resolution);
  const kind = classifyMode(request.mode, request);
  const content: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  let ratioToSend: string | undefined;

  if (kind === "text") {
    if (request.images?.length || request.firstFrame || request.lastFrame || request.videos?.length || request.audios?.length) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    ratioToSend = normalizeRatio(request.ratio, true) ?? "adaptive";
  } else if (kind === "frames") {
    if (request.videos?.length || request.audios?.length) {
      throw new Error("首帧/首尾帧模式不能传入参考视频或参考音频");
    }
    let firstFrame = request.firstFrame;
    let lastFrame = request.lastFrame;
    if (request.images?.length) {
      if (firstFrame || lastFrame) throw new Error("首帧/尾帧图片重复传入，请只保留一处");
      if (request.images.length > 2) throw new Error("首帧/尾帧最多各 1 张图片");
      firstFrame = request.images[0];
      if (request.images.length === 2) lastFrame = request.images[1];
    }
    if (request.mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
      throw new Error("首尾帧模式需要同时提供首帧和尾帧图片");
    }
    if (!firstFrame && !lastFrame) throw new Error("图生视频需要提供首帧或尾帧图片");
    if (request.mode === "startFrameOptional" && !lastFrame && firstFrame) {
      lastFrame = firstFrame;
      firstFrame = undefined;
    }
    if (firstFrame) {
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(firstFrame, "首帧图片") }, role: "first_frame" });
    }
    if (lastFrame) {
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(lastFrame, "尾帧图片") }, role: "last_frame" });
    }
    const rawRatio = request.ratio;
    ratioToSend = rawRatio === undefined || rawRatio === null || rawRatio === "" ? "adaptive" : normalizeRatio(rawRatio, true);
  } else {
    if (request.firstFrame || request.lastFrame) throw new Error("多模态参考生视频不能同时传入首帧或尾帧图片");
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
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(item, `参考图片${index + 1}`) }, role: "reference_image" });
    });
    videos.forEach((item, index) => {
      content.push({ type: "video_url", video_url: { url: resolveMediaUrl(item, `参考视频${index + 1}`) }, role: "reference_video" });
    });
    audios.forEach((item, index) => {
      content.push({ type: "audio_url", audio_url: { url: resolveMediaUrl(item, `参考音频${index + 1}`) }, role: "reference_audio" });
    });
    ratioToSend = normalizeRatio(request.ratio, true) ?? "adaptive";
  }

  const payload: Record<string, unknown> = {
    model: MODEL_ID,
    content,
    ratio: ratioToSend,
    duration,
  };
  if (resolution !== undefined) payload.resolution = resolution;
  if (returnLastFrame) payload.options = { return_last_frame: true };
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
        const status = typeof record.status === "string" ? record.status.toLowerCase() : "";
        if (status === "succeeded" || status === "success") {
          const contentValue = record.content;
          const videoUrl =
            contentValue && typeof contentValue === "object"
              ? (contentValue as Record<string, unknown>).video_url
              : undefined;
          if (typeof videoUrl !== "string" || !URL.canParse(videoUrl) || !/^https?:\/\//i.test(videoUrl)) {
            throw new Error("视频任务已完成，但响应中没有有效的视频地址");
          }
          ensureNotAborted(ctx.signal);
          return [{ mediaType: "video", type: "url", url: videoUrl }];
        }
        if (status === "failed" || status === "fail") {
          const reason = formatTaskError(record.error);
          const requestId = typeof record.request_id === "string" && record.request_id ? `（request_id: ${record.request_id}）` : "";
          throw Object.assign(new Error(`视频生成失败${reason ? "：" + reason : ""}${requestId}`), { code: "MEDIA_TASK_FAILED" });
        }
        if (status === "cancelled" || status === "canceled") {
          throw Object.assign(new Error("视频任务已被取消，如需结果请重新提交任务"), { code: "MEDIA_TASK_FAILED" });
        }
        transientMessage = "";
      }
    }
    if (Date.now() >= deadline) {
      throw new Error(`等待视频生成超时，任务可能仍在处理中（任务编号：${taskId}${transientMessage ? "；最近一次查询：" + transientMessage : ""}）`);
    }
    await sleep(POLL_INTERVAL_MS, ctx.signal);
  }
}

export default {
  id: "tokenhubWandVideo",
  label: "腾讯云 TokenHub WAND 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · WAND-Vega-Video 生视频适配说明

- 提交接口：POST https://tokenhub.tencentmaas.com/v1/wand/vega-videos/tasks
- 查询接口：GET https://tokenhub.tencentmaas.com/v1/wand/vega-videos/tasks/{id}
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）
- 模型与规格：wand-vega-video-1.0-lite，时长 4~15 秒（默认 5 秒），清晰度 768P / 1080P / 2K / 4K，画面比例 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16 / adaptive（默认）。
- 支持模式：文生视频、首帧/首尾帧生视频（首帧或尾帧最多各 1 张）、多模态参考生视频（参考图片最多 9 张、参考视频最多 3 段、参考音频最多 3 段，合计最多 12 个，且至少包含 1 个参考图片或参考视频）。
- 扩展参数：returnLastFrame 对应 options.return_last_frame，返回生成视频的尾帧。
- 素材传参：接口暂不支持 Base64 内联，图片/视频/音频素材需使用公网可访问的 http/https 链接。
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
      "id": "wand-vega-video-1.0-lite",
      "label": "WAND-Vega-Video-1.0-Lite",
      "type": "video",
      "rules": [
        { "type": "switch", "field": "returnLastFrame", "title": "返回尾帧图片", "value": false }
      ],
      "durationResolutionMap": [
        {
          "duration": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["768P", "1080P", "2K", "4K"],
          "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]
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
    if (!request || request.model !== MODEL_ID) throw new Error("不支持的模型：" + String(request?.model));
    const payload = buildPayload(request);
    const response = await fetchWithTimeout(
      this,
      SUBMIT_URL,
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
    const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    if (!response.ok) {
      throw new Error(`提交视频任务失败（HTTP ${response.status}）：${describeError(data, response.text)}`);
    }
    const rawId = typeof record.id === "string" ? record.id.trim() : typeof record.task_id === "string" ? record.task_id.trim() : "";
    if (!rawId) throw new Error("接口未返回任务编号：" + describeError(data, response.text));
    await this.saveTaskData?.({ kind: TASK_KIND, model: MODEL_ID, taskId: rawId });
    return await waitForVideo(this, apiKey, rawId);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    if (!data || typeof data !== "object") throw new Error("恢复数据无效");
    if (data.kind !== TASK_KIND || data.model !== MODEL_ID) throw new Error("恢复数据无效");
    const taskId = typeof data.taskId === "string" ? data.taskId.trim() : "";
    if (!taskId) throw new Error("恢复数据无效");
    const apiKey = readApiKey(this);
    return await waitForVideo(this, apiKey, taskId);
  },
};
