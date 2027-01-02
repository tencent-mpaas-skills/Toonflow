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

const TASK_KIND = "tokenhubHyVideo";
const MODEL_ID = "hy-video-v1.5";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/hunyuan-video/generation";
const TASK_URL_PREFIX = "https://tokenhub.tencentmaas.com/v1/wand/hunyuan-video/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 4000;
const RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/png": "image/png",
};
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_FOOTNOTE_LENGTH = 16;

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

// ACT: 图生视频支持图片 URL（image_url）或 Base64 Data URL（image），文档仅支持 jpg/jpeg/png 且 ≤10MB。
function resolveImageField(input: MediaInput): { image?: string; image_url?: string } {
  if (!input || typeof input !== "object") throw new Error("参考图片内容无效");
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      throw new Error("参考图片需要是 http/https 公网可访问地址，或改为上传文件");
    }
    return { image_url: url };
  }
  if (input.type === "base64") {
    if (typeof input.data !== "string" || !input.data) throw new Error("参考图片内容为空");
    let mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0].trim().toLowerCase() : "";
    let data = input.data.trim();
    const prefix = /^data:([^;,]+);base64,/i.exec(data);
    if (prefix) {
      if (!mime) mime = prefix[1].trim().toLowerCase();
      data = data.slice(prefix[0].length);
    }
    const normalized = IMAGE_MIMES[mime];
    if (!normalized) throw new Error("参考图片格式不支持，仅支持 JPG/JPEG/PNG");
    if (!data) throw new Error("参考图片内容为空");
    const approximateBytes = Math.floor((data.length * 3) / 4);
    if (approximateBytes > MAX_IMAGE_BYTES) throw new Error("参考图片超过 10MB 上限，请改用公网链接");
    return { image: `data:${normalized};base64,${data}` };
  }
  if (input.type === "binary") {
    const mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0].trim().toLowerCase() : "";
    const normalized = IMAGE_MIMES[mime];
    if (!normalized) throw new Error("参考图片格式不支持，仅支持 JPG/JPEG/PNG");
    if (!(input.data instanceof Uint8Array) || input.data.byteLength === 0) throw new Error("参考图片内容为空");
    if (input.data.byteLength > MAX_IMAGE_BYTES) throw new Error("参考图片超过 10MB 上限，请改用公网链接");
    return { image: `data:${normalized};base64,${Buffer.from(input.data).toString("base64")}` };
  }
  throw new Error("参考图片来源类型不支持");
}

function buildPayload(request: VideoRequest): Record<string, unknown> {
  const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
  if (request.videos?.length || request.audios?.length) {
    throw new Error("hy-video-v1.5 不支持参考视频或参考音频");
  }
  if (Array.isArray(request.mode) || request.mode === "multiReference") {
    throw new Error("hy-video-v1.5 仅支持文生视频或单张图片图生视频");
  }
  if (request.generateAudio !== undefined && request.generateAudio !== false) {
    throw new Error("该接口文档未提供音频开关参数");
  }

  const images = request.images ?? [];
  if (images.length > 1) throw new Error("hy-video-v1.5 仅支持 1 张参考图片");
  if (request.lastFrame) throw new Error("hy-video-v1.5 仅支持单张图片，不支持分别传入首帧和尾帧");
  const imageInput = images[0] ?? request.firstFrame;
  if (request.images?.length && request.firstFrame) throw new Error("参考图片重复传入，请只保留一处");

  if (request.mode !== undefined && request.mode !== "text" && request.mode !== "singleImage") {
    throw new Error("hy-video-v1.5 仅支持文生视频或单张图片图生视频");
  }
  if (request.mode === "text" && imageInput) {
    throw new Error("文生视频不能传入参考图片");
  }

  const other = request.other && typeof request.other === "object" ? (request.other as Record<string, unknown>) : {};
  for (const key of Object.keys(other)) {
    if (!["negativePrompt", "revise", "moderation", "seed", "footnote"].includes(key)) {
      throw new Error(`不支持的参数：${key}`);
    }
  }

  let negativePrompt = "";
  if (other.negativePrompt !== undefined && other.negativePrompt !== null) {
    if (typeof other.negativePrompt !== "string") throw new Error("负向提示词（negativePrompt）必须为字符串");
    negativePrompt = other.negativePrompt.trim();
  }
  let revise: boolean | undefined;
  if (other.revise !== undefined && other.revise !== null) {
    if (typeof other.revise !== "boolean") throw new Error("提示词改写参数（revise）必须为布尔值");
    revise = other.revise;
  }
  let moderation: boolean | undefined;
  if (other.moderation !== undefined && other.moderation !== null) {
    if (typeof other.moderation !== "boolean") throw new Error("内容审核参数（moderation）必须为布尔值");
    moderation = other.moderation;
  }
  let seed: number | undefined;
  if (other.seed !== undefined && other.seed !== null && other.seed !== "") {
    if (typeof other.seed !== "number" || !Number.isInteger(other.seed) || other.seed < 0 || other.seed > 4294967295) {
      throw new Error("随机种子（seed）必须为 0~4294967295 的整数");
    }
    seed = other.seed;
  }
  let footnote = "";
  if (other.footnote !== undefined && other.footnote !== null) {
    if (typeof other.footnote !== "string") throw new Error("水印脚注（footnote）必须为字符串");
    footnote = other.footnote.replace(/[\r\n\s]/g, "");
    if ([...footnote].length > MAX_FOOTNOTE_LENGTH) throw new Error(`水印脚注最多 ${MAX_FOOTNOTE_LENGTH} 个字符`);
  }

  const duration = request.duration === undefined || request.duration === null ? undefined : request.duration;
  if (duration !== undefined && duration !== 5) throw new Error("hy-video-v1.5 当前版本固定生成 5 秒视频");
  const rawResolution = request.resolution;
  let resolution: string | undefined;
  if (rawResolution !== undefined && rawResolution !== null && rawResolution !== "") {
    if (typeof rawResolution !== "string" || rawResolution.trim().toLowerCase() !== "720p") {
      throw new Error("hy-video-v1.5 当前版本固定输出 720p");
    }
    resolution = "720p";
  }

  const payload: Record<string, unknown> = { model: MODEL_ID };
  if (imageInput) {
    const field = resolveImageField(imageInput);
    if (field.image) payload.image = field.image;
    if (field.image_url) payload.image_url = field.image_url;
    if (prompt) payload.prompt = prompt;
  } else {
    if (!prompt) throw new Error("文生视频需要填写提示词");
    payload.prompt = prompt;
    const rawRatio = request.ratio;
    if (rawRatio !== undefined && rawRatio !== null && rawRatio !== "") {
      if (typeof rawRatio !== "string" || !RATIOS.includes(rawRatio.trim())) {
        throw new Error(`不支持的画面比例：${String(rawRatio)}，可选：${RATIOS.join("、")}`);
      }
      payload.aspect_ratio = rawRatio.trim();
    }
  }
  if (negativePrompt) payload.negative_prompt = negativePrompt;
  if (revise !== undefined) payload.revise = revise;
  if (moderation !== undefined) payload.moderation = { value: moderation };
  if (seed !== undefined) payload.seed = seed;
  if (footnote) payload.footnote = footnote;
  if (duration !== undefined) payload.duration = duration;
  if (resolution !== undefined) payload.resolution = resolution;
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
          const videosValue = record.videos;
          const first = Array.isArray(videosValue) && videosValue.length ? videosValue[0] : undefined;
          const videoUrl = first && typeof first === "object" ? (first as Record<string, unknown>).url : undefined;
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
  id: "tokenhubHyVideo",
  label: "腾讯云 TokenHub 混元生视频",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · 混元生视频适配说明

- 提交接口：POST https://tokenhub.tencentmaas.com/v1/wand/hunyuan-video/generation
- 查询接口：GET https://tokenhub.tencentmaas.com/v1/wand/hunyuan-video/tasks/{task_id}
- 鉴权方式：请求头 Authorization: Bearer API Key（在腾讯云 TokenHub 控制台获取）
- 模型与规格：hy-video-v1.5，固定 5 秒、720p；文生视频支持 16:9 / 9:16 / 1:1 / 4:3 / 3:4 画面比例。
- 支持模式：文生视频、单张图片图生视频（携带图片即为图生视频，图生视频不支持 aspect_ratio，画面比例由输入图片决定）。
- 参数说明：image（Base64 Data URL）与 image_url（公网 URL）二选一，支持 jpg/jpeg/png，单张 ≤10MB；扩展参数支持 negativePrompt（负向提示词）、revise（提示词智能改写）、moderation（内容审核，接口要求传 {"value": 布尔值}）、seed（随机种子）、footnote（右下角水印，最多 16 个字符）。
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
      "id": "hy-video-v1.5",
      "label": "Hy-Video-v1.5",
      "type": "video",
      "rules": [
        {
          "type": "input",
          "field": "negativePrompt",
          "title": "负向提示词",
          "value": "",
          "props": { "placeholder": "描述不希望出现的内容" }
        },
        { "type": "switch", "field": "revise", "title": "提示词智能改写", "value": false },
        { "type": "switch", "field": "moderation", "title": "内容审核", "value": true },
        {
          "type": "inputNumber",
          "field": "seed",
          "title": "随机种子",
          "props": { "min": 0, "max": 4294967295, "step": 1, "precision": 0, "controlsPosition": "right", "placeholder": "留空随机" }
        },
        {
          "type": "input",
          "field": "footnote",
          "title": "水印脚注（右下角，最多 16 字符）",
          "value": "",
          "props": { "maxlength": 16, "placeholder": "留空不添加水印" }
        }
      ],
      "durationResolutionMap": [
        {
          "duration": [5],
          "resolution": ["720P"],
          "ratio": ["16:9", "9:16", "1:1", "4:3", "3:4"]
        }
      ],
      "mode": [
        "text",
        "singleImage"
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
    if (record.status === "failed" || (record.error && typeof record.error === "object")) {
      throw new Error("提交视频任务失败：" + describeError(data, response.text));
    }
    const taskId = typeof record.task_id === "string" ? record.task_id.trim() : "";
    if (!taskId) throw new Error("提交成功但接口未返回任务 ID：" + describeError(data, response.text));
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
