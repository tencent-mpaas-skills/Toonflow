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

const TASK_KIND = "tokenhubVegaRtcVideo";
const MODEL_ID = "wand-vega-video-1.0-rtc";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 5000;
const RESOLUTIONS = ["480P", "720P", "1080P"];
const RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"];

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

function resolveMediaUrl(input: MediaInput, label: string): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是公网可访问的 http/https 地址`);
    }
    return url;
  }
  if (input.type === "base64" || input.type === "binary") {
    throw new Error(`${label}需要可公网访问的素材地址，暂不支持上传文件或 Base64 内联`);
  }
  throw new Error(`${label}来源类型不支持`);
}

function classifyMode(mode: VideoMode | undefined, request: VideoRequest): "text" | "frames" | "reference" {
  if (Array.isArray(mode) || mode === "multiReference") return "reference";
  if (mode === "text") return "text";
  if (mode === "singleImage" || mode === "startEndRequired" || mode === "endFrameOptional" || mode === "startFrameOptional") return "frames";
  if (request.videos?.length || request.audios?.length) return "reference";
  if (request.firstFrame || request.lastFrame) return "frames";
  if (request.images?.length) return "frames";
  return "text";
}

function buildPayload(request: VideoRequest): Record<string, unknown> {
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写文本提示词");

  if (request.generateAudio !== undefined && request.generateAudio !== false) {
    throw new Error("该接口文档未提供音频开关参数");
  }
  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (key !== "enableIr") throw new Error(`不支持的参数：${key}`);
  }
  let enableIr: number | undefined;
  if (other.enableIr !== undefined && other.enableIr !== null) {
    if (typeof other.enableIr !== "number" || ![0, 1, 2].includes(other.enableIr)) {
      throw new Error("提示词优化策略（enableIr）仅支持 0、1、2");
    }
    enableIr = other.enableIr;
  }

  if (request.duration === undefined || request.duration === null) throw new Error("请指定视频时长（4~15 的整数秒）");
  if (typeof request.duration !== "number" || !Number.isInteger(request.duration) || request.duration < 4 || request.duration > 15) {
    throw new Error("视频时长必须为 4~15 的整数秒");
  }
  if (typeof request.resolution !== "string" || !request.resolution.trim()) {
    throw new Error(`请指定清晰度，可选：${RESOLUTIONS.join("、")}`);
  }
  const resolution = request.resolution.trim().toUpperCase();
  if (!RESOLUTIONS.includes(resolution)) {
    throw new Error(`不支持的清晰度：${request.resolution}，可选：${RESOLUTIONS.join("、")}`);
  }

  const kind = classifyMode(request.mode, request);
  const content: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  let defaultRatio = "16:9";

  if (kind === "text") {
    if (request.images?.length || request.firstFrame || request.lastFrame || request.videos?.length || request.audios?.length) {
      throw new Error("文生视频不能传入图片、视频或音频参考素材");
    }
    defaultRatio = "16:9";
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
    if (lastFrame && !firstFrame) throw new Error("尾帧必须搭配首帧使用");
    if (!firstFrame && !lastFrame) throw new Error("图生视频需要提供首帧图片");
    if (firstFrame) {
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(firstFrame, "首帧图片") }, role: "first_frame" });
    }
    if (lastFrame) {
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(lastFrame, "尾帧图片") }, role: "last_frame" });
    }
    defaultRatio = "adaptive";
  } else {
    if (request.firstFrame || request.lastFrame) throw new Error("首帧/尾帧不能与参考素材混用");
    const images = request.images ?? [];
    const videos = request.videos ?? [];
    const audios = request.audios ?? [];
    if (!images.length && !videos.length && !audios.length) {
      throw new Error("参考生视频至少需要 1 个参考素材");
    }
    if (images.length > 9) throw new Error("参考图最多 9 张");
    if (videos.length > 3) throw new Error("参考视频最多 3 个");
    if (audios.length > 3) throw new Error("参考音频最多 3 个");
    if (audios.length && !images.length && !videos.length) {
      throw new Error("参考音频必须搭配参考图或参考视频使用");
    }
    images.forEach((item, index) => {
      content.push({ type: "image_url", image_url: { url: resolveMediaUrl(item, `参考图${index + 1}`) }, role: "reference_image" });
    });
    videos.forEach((item, index) => {
      content.push({ type: "video_url", video_url: { url: resolveMediaUrl(item, `参考视频${index + 1}`) }, role: "reference_video" });
    });
    audios.forEach((item, index) => {
      content.push({ type: "audio_url", audio_url: { url: resolveMediaUrl(item, `参考音频${index + 1}`) }, role: "reference_audio" });
    });
    defaultRatio = "adaptive";
  }

  let ratio = typeof request.ratio === "string" ? request.ratio.trim() : "";
  if (!ratio) ratio = defaultRatio;
  if (!RATIOS.includes(ratio)) {
    throw new Error(`不支持的画面比例：${ratio}，可选：${RATIOS.join("、")}`);
  }

  const payload: Record<string, unknown> = {
    model: MODEL_ID,
    content,
    duration: request.duration,
    resolution,
    ratio,
  };
  if (enableIr !== undefined) payload.enable_ir = enableIr;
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
        const task = record.task && typeof record.task === "object" ? (record.task as Record<string, unknown>) : record;
        const status = typeof task.status === "string" ? task.status.toLowerCase() : "";
        if (status === "succeeded" || status === "success") {
          const content = task.content;
          const videoUrl = content && typeof content === "object" ? (content as Record<string, unknown>).url : undefined;
          if (typeof videoUrl !== "string" || !URL.canParse(videoUrl) || !/^https?:\/\//i.test(videoUrl)) {
            throw new Error("视频任务已完成，但响应中没有有效的视频地址");
          }
          ensureNotAborted(ctx.signal);
          return [{ mediaType: "video", type: "url", url: videoUrl }];
        }
        if (status === "failed" || status === "fail") {
          const reason = typeof task.error === "string" ? task.error : describeError(record, "");
          throw Object.assign(new Error(`视频生成失败${reason ? "：" + reason : ""}`), { code: "MEDIA_TASK_FAILED" });
        }
        if (status === "canceled" || status === "cancelled") {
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
  id: "tokenhubVegaRtcVideo",
  label: "腾讯云 TokenHub Vega RTC 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · Vega RTC 生视频适配说明

- 异步提交：POST https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async
- 查询任务：GET https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/tasks/{task_id}
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）
- 模型与规格：wand-vega-video-1.0-rtc，时长 4~15 整数秒，清晰度 480P / 720P / 1080P，画面比例 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16 / adaptive（不传时纯文生默认 16:9，带素材默认 adaptive）。
- 支持模式：文生视频、首帧、首尾帧、多模态参考（参考图最多 9 张、参考视频最多 3 个、参考音频最多 3 个；参考音频必须搭配参考图或参考视频；首帧/尾帧不能与参考素材混用；尾帧必须搭配首帧）。
- 扩展参数：enableIr 提示词优化策略（0 关闭 / 1 标准，默认 / 2 高级）。
- 素材传参：图片、视频、音频需使用公网可访问的 http/https 地址（图片 ≤30MB、视频 ≤50MB、音频 ≤15MB），暂不支持上传文件或 Base64 内联。
- 生成结果为临时视频地址，有效期约 1 小时，请及时转存。`,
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
      "id": "wand-vega-video-1.0-rtc",
      "label": "Vega RTC",
      "type": "video",
      "rules": [
        {
          "type": "select",
          "field": "enableIr",
          "title": "提示词优化",
          "value": 1,
          "options": [
            { "label": "关闭提示词优化（0）", "value": 0 },
            { "label": "标准优化（1）", "value": 1 },
            { "label": "高级优化（2）", "value": 2 }
          ]
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          "resolution": ["480P", "720P", "1080P"],
          "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"]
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
    if (!response.ok) {
      throw new Error(`提交视频任务失败（HTTP ${response.status}）：${describeError(data, response.text)}`);
    }
    const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const taskId = typeof record.task_id === "string" ? record.task_id.trim() : "";
    if (!taskId) throw new Error("接口未返回任务编号：" + describeError(data, response.text));
    await this.saveTaskData?.({ kind: TASK_KIND, model: MODEL_ID, taskId });
    return await waitForVideo(this, apiKey, taskId);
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
