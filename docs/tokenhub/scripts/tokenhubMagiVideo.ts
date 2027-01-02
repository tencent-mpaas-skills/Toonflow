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

const TASK_KIND = "tokenhubMagiVideo";
const MODEL_ID = "magi-video-v2";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/magi-video/generation";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/magi-video/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 6000;
const MAX_PROMPT_LENGTH = 15000;
const MAX_URL_LENGTH = 8192;
const ASPECT_RATIO_PATTERN = /^[1-9]\d{0,4}:[1-9]\d{0,4}$/;
const MAX_IMAGES = 10;
const MAX_VIDEOS = 5;
const MAX_AUDIOS = 5;
const MAX_PARTS = 21;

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

// ACT: 文档要求参考素材使用公网 HTTPS 地址（≤8192 字符），不支持 Base64 内联。
function resolveMediaUrl(input: MediaInput, label: string): string {
  if (!input || typeof input !== "object") throw new Error(`${label}内容无效`);
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error(`${label}需要是公网可访问的 HTTPS 地址`);
    }
    if (url.length > MAX_URL_LENGTH) throw new Error(`${label}地址长度不能超过 ${MAX_URL_LENGTH} 个字符`);
    return url;
  }
  if (input.type === "base64" || input.type === "binary") {
    throw new Error(`${label}暂不支持上传文件或 Base64 内联，请使用公网可访问的 HTTPS 链接`);
  }
  throw new Error(`${label}来源类型不支持`);
}

function normalizeRatio(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("请指定画面比例，例如 16:9、9:16、1:1");
  const ratio = value.trim();
  if (!ASPECT_RATIO_PATTERN.test(ratio)) {
    throw new Error(`画面比例格式不正确：${value}，需为「宽:高」格式（两侧各 1~5 位数字且不含前导零），例如 16:9`);
  }
  return ratio;
}

function normalizeEnhancePrompt(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === "" || value === "default") return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error("提示词增强参数（enhancePrompt）仅支持「模型默认」「开启」「关闭」");
}

function normalizeSeed(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < -1 || value > 4294967295) {
    throw new Error("随机种子（seed）必须为 -1 或 0~4294967295 的整数");
  }
  return value === -1 ? undefined : value;
}

function buildPayload(request: VideoRequest): Record<string, unknown> {
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (!prompt) throw new Error("请填写提示词");
  if ([...prompt].length > MAX_PROMPT_LENGTH) throw new Error(`提示词最多 ${MAX_PROMPT_LENGTH} 个字符`);

  if (request.mode !== undefined && !Array.isArray(request.mode) && request.mode !== "text" && request.mode !== "multiReference") {
    throw new Error("magi-video-v2 不支持首帧/尾帧模式，仅支持文生视频或多模态参考（图片/视频/音频）");
  }
  if (request.firstFrame || request.lastFrame) {
    throw new Error("magi-video-v2 暂不支持首帧/尾帧参数，请改用参考图片");
  }
  const images = request.images ?? [];
  const videos = request.videos ?? [];
  const audios = request.audios ?? [];
  const hasReference = images.length + videos.length + audios.length > 0;
  if (request.mode === "text" && hasReference) {
    throw new Error("文生视频不能传入图片、视频或音频参考素材");
  }
  if (images.length > MAX_IMAGES) throw new Error(`参考图最多 ${MAX_IMAGES} 张`);
  if (videos.length > MAX_VIDEOS) throw new Error(`参考视频最多 ${MAX_VIDEOS} 段`);
  if (audios.length > MAX_AUDIOS) throw new Error(`参考音频最多 ${MAX_AUDIOS} 段`);
  if (1 + images.length + videos.length + audios.length > MAX_PARTS) {
    throw new Error("多模态输入数组最多 21 项（1 条文本 + 最多 20 个参考素材）");
  }

  const parts: Record<string, unknown>[] = [{ type: "text", text: prompt }];
  images.forEach((item, index) => {
    parts.push({ type: "reference_image", image: { url: resolveMediaUrl(item, `参考图${index + 1}`) } });
  });
  videos.forEach((item, index) => {
    parts.push({ type: "reference_video", video: { url: resolveMediaUrl(item, `参考视频${index + 1}`) } });
  });
  audios.forEach((item, index) => {
    parts.push({ type: "reference_audio", audio: { url: resolveMediaUrl(item, `参考音频${index + 1}`) } });
  });

  const duration = request.duration;
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 4 || duration > 30) {
    throw new Error("视频时长必须为 4~30 的整数秒");
  }
  const aspectRatio = normalizeRatio(request.ratio);

  const rawResolution = request.resolution;
  let resolution: string | undefined;
  if (rawResolution !== undefined && rawResolution !== null && rawResolution !== "") {
    if (typeof rawResolution !== "string" || rawResolution.trim().toLowerCase() !== "1080p") {
      throw new Error("magi-video-v2 当前仅支持 1080p 清晰度");
    }
    resolution = "1080p";
  }

  if (request.generateAudio !== undefined && request.generateAudio !== null && typeof request.generateAudio !== "boolean") {
    throw new Error("生成音频参数（generateAudio）必须为布尔值");
  }

  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (!["enhancePrompt", "seed"].includes(key)) throw new Error(`不支持的参数：${key}`);
  }
  const enhancePrompt = normalizeEnhancePrompt(other.enhancePrompt);
  const seed = normalizeSeed(other.seed);

  const payload: Record<string, unknown> = {
    model: MODEL_ID,
    parts,
    duration,
    aspectRatio,
  };
  if (resolution !== undefined) payload.resolution = resolution;
  if (enhancePrompt !== undefined) payload.enhancePrompt = enhancePrompt;
  if (request.generateAudio !== undefined && request.generateAudio !== null) payload.generateAudio = request.generateAudio;
  if (seed !== undefined) payload.seed = seed;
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
          const output = record.output;
          const videoUrl = output && typeof output === "object" ? (output as Record<string, unknown>).videoUrl : undefined;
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
  id: "tokenhubMagiVideo",
  label: "腾讯云 TokenHub MAGI 生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · MAGI v2 生视频适配说明

- 提交接口：POST https://tokenhub.tencentmaas.com/v1/wand/magi-video/generation
- 查询接口：GET https://tokenhub.tencentmaas.com/v1/wand/magi-video/tasks/{task_id}
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）
- 模型与规格：magi-video-v2，时长 4~30 秒（正整数秒），清晰度 1080p，画面比例自定义「宽:高」（页面提供 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16）。
- 支持模式：文生视频、多模态参考（参考图最多 10 张、参考视频最多 5 段、参考音频最多 5 段；parts 最多 21 项，必须包含且仅包含一条非空文本）。暂不支持首帧/尾帧。
- 参数说明：generateAudio 是否生成音频（默认 true，页面「生成音频」开关）；enhancePrompt 提示词增强（默认/开启/关闭）；seed 随机种子（不填或 -1 随机，0~4294967295 固定）；提示词 ≤15000 字符。
- 素材传参：参考素材需使用公网可访问的 HTTPS 地址（≤8192 字符），接口暂不支持上传文件或 Base64 内联。参考图支持 JPEG/PNG/WebP/BMP/TIFF/GIF/HEIC/HEIF（<30MB）；参考视频支持 MP4/MOV，2~30 秒、≤200MB、合计 ≤30 秒；参考音频支持 WAV/MP3，2~30 秒、≤15MB、合计 ≤30 秒。
- 生成结果为临时视频地址，有效期约 60 分钟，请及时转存。`,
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
      "id": "magi-video-v2",
      "label": "MAGI-Video-v2",
      "type": "video",
      "audio": "optional",
      "rules": [
        {
          "type": "select",
          "field": "enhancePrompt",
          "title": "提示词增强",
          "value": "default",
          "options": [
            { "label": "模型默认", "value": "default" },
            { "label": "开启", "value": "true" },
            { "label": "关闭", "value": "false" }
          ]
        },
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子（-1 随机）",
          "props": { "min": -1, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空或 -1 随机" }
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
          "resolution": ["1080P"],
          "ratio": ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]
        }
      ],
      "mode": [
        "text",
        [
          "imageReference:10",
          "videoReference:5",
          "audioReference:5"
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
    const taskId = typeof record.id === "string" ? record.id.trim() : typeof record.id === "number" ? String(record.id) : "";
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
