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

const PROVIDER_ID = "tokenhubWandImageOutpainting";
const MODEL_ID = "wand-image-outpainting";
const TOOL_NAME = "WAND AI 扩图";
const TASK_KIND = "tokenhubWandImageOutpainting";
const OUTPUT_MEDIA_TYPE = "image" as "image" | "audio";
const DEFAULT_OUTPUT_MIME = "image/png";
const SUBMIT_URL = "https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting";
const TASK_URL_PREFIX = SUBMIT_URL + "/tasks/";
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 7200000;
const POLL_INTERVAL_MS = 5000;
const ALLOWED_OTHER = ["aspectRatio", "width", "height"];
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

function mediaToDataUrl(input: MediaInput, label: string, expectedPrefix: "image/" | "audio/" | "video/"): string {
  if (!input || typeof input !== "object") throw new Error(label + "内容无效");
  if (input.type === "url") return publicUrl(input.url, label);
  let raw = "";
  if (input.type === "base64") {
    raw = typeof input.data === "string" ? input.data.trim() : "";
    const match = /^data:[^;]+;base64,(.*)$/is.exec(raw);
    if (match) raw = match[1]!.trim();
    if (!raw) throw new Error(label + "内容为空");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error(label + "Base64 内容无效");
  } else if (input.type === "binary") {
    if (!input.data || typeof input.data.byteLength !== "number" || !input.data.byteLength) throw new Error(label + "内容为空");
    raw = Buffer.from(input.data).toString("base64");
  } else {
    throw new Error(label + "来源类型不支持");
  }
  const mime = typeof input.mimeType === "string" ? input.mimeType.split(";")[0]!.trim().toLowerCase() : "";
  if (!mime.startsWith(expectedPrefix)) throw new Error(label + "仅支持 " + expectedPrefix.replace("/", "") + " 文件");
  return "data:" + mime + ";base64," + raw;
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

function validateBase(request: AudioRequest): Record<string, unknown> {
  if (!request || typeof request !== "object") throw new Error("请求参数无效");
  if (request.model !== MODEL_ID) throw new Error("不支持的模型，仅支持 " + MODEL_ID);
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

function readDim(other: Record<string, unknown>, key: string, label: string, min: number, max: number, required: boolean): number | null {
  const value = other[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error("请填写" + label);
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(label + "需为 " + min + "~" + max + " 的整数");
  }
  return value;
}

function taskErrorDetail(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const err = value as Record<string, unknown>;
    const message = typeof err.message === "string" ? err.message.trim()
      : typeof err.message_zh === "string" ? err.message_zh.trim() : "";
    const code = err.code !== undefined && err.code !== null ? String(err.code) : "";
    const type = typeof err.type === "string" ? err.type.trim() : "";
    return [code ? `[${code}]` : "", message || type].filter(Boolean).join(" ").trim();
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

async function waitForResult(ctx: Context, apiKey: string, taskId: string, mimeType: string): Promise<MediaAsset[]> {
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
      if (!fileUrl) throw new Error(TOOL_NAME + "任务已完成但未返回结果地址");
      return [{ mediaType: OUTPUT_MEDIA_TYPE, type: "url", url: publicUrl(fileUrl, "结果地址"), mimeType }];
    }
    if (body.error) {
      const detail = taskErrorDetail(body.error) || "任务执行失败";
      throw Object.assign(new Error(TOOL_NAME + "失败：" + detail), { code: "MEDIA_TASK_FAILED" });
    }
    throw new Error(TOOL_NAME + "任务状态异常：" + (status || "未知"));
  }
}

function imageUrlFromRequest(request: AudioRequest): string {
  if ((request.videos?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0) {
    throw new Error(TOOL_NAME + "仅支持输入图片，不支持视频或音频参考");
  }
  const images = request.images ?? [];
  if (!images.length) throw new Error("请选择图片素材");
  if (images.length > 1) throw new Error(TOOL_NAME + "一次仅支持 1 张图片");
  return mediaToDataUrl(images[0]!, "输入图片", "image/");
}

function buildPayload(request: AudioRequest): { payload: Record<string, unknown>; mimeType: string } {
  const other = validateBase(request);
  const imageUrl = imageUrlFromRequest(request);
  const aspects = ["1:1", "3:2", "2:3", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
  const aspectRatio = readString(other, "aspectRatio");
  if (aspectRatio && !aspects.includes(aspectRatio)) throw new Error("目标宽高比仅支持 " + aspects.join("、"));
  const width = readDim(other, "width", "输出宽度", 128, 4096, false);
  const height = readDim(other, "height", "输出高度", 128, 4096, false);
  const checkShortSide = (w: number, h: number) => {
    if (Math.min(w, h) > 2048) throw new Error(`输出宽高的短边不能超过 2048（最大 4096x2048），当前为 ${w}x${h}`);
  };
  if (width !== null && height !== null) {
    checkShortSide(width, height);
  } else if (aspectRatio && (width !== null || height !== null)) {
    const [ratioW, ratioH] = aspectRatio.split(":").map(Number) as [number, number];
    const fmt = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(1);
    if (width !== null) {
      const computedHeight = width * ratioH / ratioW;
      const size = `${width}x${fmt(computedHeight)}`;
      if (computedHeight > 4096 + 1e-9) throw new Error(`按宽高比 ${aspectRatio} 计算的输出尺寸为 ${size}，宽高不能超过 4096`);
      if (Math.min(width, computedHeight) > 2048 + 1e-9) throw new Error(`按宽高比 ${aspectRatio} 计算的输出尺寸为 ${size}，短边不能超过 2048（最大 4096x2048）`);
    } else if (height !== null) {
      const computedWidth = height * ratioW / ratioH;
      const size = `${fmt(computedWidth)}x${height}`;
      if (computedWidth > 4096 + 1e-9) throw new Error(`按宽高比 ${aspectRatio} 计算的输出尺寸为 ${size}，宽高不能超过 4096`);
      if (Math.min(computedWidth, height) > 2048 + 1e-9) throw new Error(`按宽高比 ${aspectRatio} 计算的输出尺寸为 ${size}，短边不能超过 2048（最大 4096x2048）`);
    }
  }
  const payload: Record<string, unknown> = { image_url: imageUrl };
  if (aspectRatio) payload.aspect_ratio = aspectRatio;
  if (width !== null) payload.width = width;
  if (height !== null) payload.height = height;
  return { payload, mimeType: "image/png" };
}

export default {
  id: "tokenhubWandImageOutpainting",
  label: "腾讯云 TokenHub WAND AI 扩图",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: "腾讯云 TokenHub · WAND AI 扩图（image-outpainting）\n\n- 异步任务：POST /v1/wand/tool/image-outpainting 提交，轮询 GET /v1/wand/tool/image-outpainting/tasks/{task_id}，完成后读取 output.file_url。\n- 输入图片支持 http(s) 公网 URL 或 data:image/...;base64。\n- aspectRatio 目标宽高比：1:1、3:2、2:3、3:4、4:3、4:5、5:4、9:16、16:9、21:9。\n- width/height 输出宽高：有效范围 128~4096，可二选一或同时传入；宽高中的短边不能超过 2048（最大 4096x2048）。\n- 扩图只向外补全边缘画面，保留原图内容；结果图片链接有效期 24 小时，平台会自动下载并保存到项目素材。",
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
      id: "wand-image-outpainting",
      label: "WAND AI 扩图",
      type: "tool",
      rules: [
  {
    "type": "select",
    "field": "aspectRatio",
    "title": "目标宽高比",
    "value": "",
    "options": [
      {
        "label": "自动（不指定）",
        "value": ""
      },
      {
        "label": "1:1",
        "value": "1:1"
      },
      {
        "label": "3:2",
        "value": "3:2"
      },
      {
        "label": "2:3",
        "value": "2:3"
      },
      {
        "label": "3:4",
        "value": "3:4"
      },
      {
        "label": "4:3",
        "value": "4:3"
      },
      {
        "label": "4:5",
        "value": "4:5"
      },
      {
        "label": "5:4",
        "value": "5:4"
      },
      {
        "label": "9:16",
        "value": "9:16"
      },
      {
        "label": "16:9",
        "value": "16:9"
      },
      {
        "label": "21:9",
        "value": "21:9"
      }
    ]
  },
  {
    "type": "inputNumber",
    "field": "width",
    "title": "输出宽度（像素，128~4096；短边不能超过 2048，最大 4096x2048）",
    "value": null,
    "props": {
      "min": 128,
      "max": 4096,
      "step": 1,
      "precision": 0
    }
  },
  {
    "type": "inputNumber",
    "field": "height",
    "title": "输出高度（像素，128~4096；短边不能超过 2048，最大 4096x2048）",
    "value": null,
    "props": {
      "min": 128,
      "max": 4096,
      "step": 1,
      "precision": 0
    }
  }
],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    const result = buildPayload(request);
    const taskId = await submitTask(this, apiKey, result.payload);
    await this.saveTaskData?.({ kind: TASK_KIND, model: MODEL_ID, taskId });
    return await waitForResult(this, apiKey, taskId, result.mimeType ?? DEFAULT_OUTPUT_MIME);
  },
  async resumeTask(this: Context, data: any): Promise<MediaAsset[]> {
    const apiKey = readApiKey(this);
    if (!data || typeof data !== "object" || data.kind !== TASK_KIND || data.model !== MODEL_ID || typeof data.taskId !== "string" || !data.taskId.trim()) {
      throw new Error(TOOL_NAME + "任务恢复数据无效");
    }
    return await waitForResult(this, apiKey, data.taskId.trim(), DEFAULT_OUTPUT_MIME);
  },
};
