type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" };

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  audios?: (MediaInput & { text?: string })[];
  images?: MediaInput[];
  videos?: MediaInput[];
  voice?: string;
  speed?: number;
  volume?: number;
  pitch?: number;
  emotion?: string;
  language?: string;
  normalizeText?: boolean;
  format?: string;
  sampleRate?: number;
  bitrateKbps?: number;
  other?: Record<string, unknown>;
};

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: Record<string, unknown>) => Promise<void>;
  tool: {
    fetch: typeof fetch;
    errorMessage(value: unknown): string;
  };
};

const SUBMIT_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/dubbing/async_generation";
const TASK_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/dubbing/tasks/";
const MODEL_V1 = "wand-dubbing-clone-v1";
const MODEL_V2 = "wand-dubbing-clone-v2";
const REQUEST_TIMEOUT = 30000;
const TOTAL_TIMEOUT = 900000;
const POLL_INTERVAL = 3000;
const MAX_DATA_URL_LENGTH = 100 * 1024 * 1024;
const ALLOWED_OTHER = new Set(["srcLanguage", "dstLanguage"]);
const LANGUAGES = new Set(["zh", "en", "ja", "de", "fr", "ko", "ru", "uk", "pt", "it", "es", "id", "nl", "tr", "fil", "ms", "el", "fi", "hr", "sk", "pl", "sv", "hi", "bg", "ro", "ar", "cs", "da", "ta", "hun", "vi", "th", "yue"]);

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}

function videoFormat(mimeType: string): string | null {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime" || mime === "video/mov" || mime === "video/x-quicktime") return "quicktime";
  if (mime === "video/x-m4v" || mime === "video/m4v") return "m4v";
  return null;
}

function videoInputUrl(input: MediaInput): string {
  if (input.type === "url") {
    const url = input.url.trim();
    if (!isHttpUrl(url)) throw new Error("输入视频地址必须是公网可访问的 HTTP(S) 地址");
    return url;
  }
  let data: string;
  if (input.type === "base64") {
    data = input.data.trim();
    const prefix = /^data:video\/([a-z0-9.+-]+);base64,/i.exec(data);
    if (prefix) data = data.slice(prefix[0].length);
  } else if (input.type === "binary" && ArrayBuffer.isView(input.data)) {
    data = Buffer.from(input.data).toString("base64");
  } else {
    throw new Error("不支持的输入视频格式");
  }
  const format = videoFormat(input.mimeType ?? "");
  if (!format) throw new Error("仅支持 mp4、mov、m4v 格式的视频");
  if (!data) throw new Error("输入视频内容为空");
  const url = "data:video/" + format + ";base64," + data;
  if (url.length > MAX_DATA_URL_LENGTH) throw new Error("视频文件过大，转为 Base64 后不能超过 100 MB");
  return url;
}

function errorDetail(ctx: Context, value: unknown, fallback: string): string {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["message_zh", "message", "code", "type"]) {
      const item = record[key];
      if (typeof item === "string" && item.trim()) return item.trim();
    }
  }
  const text = ctx.tool.errorMessage(value);
  return text || fallback;
}

function delay(ms: number, signal: AbortSignal, message: () => string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error(message())); return; }
    const onAbort = () => { clearTimeout(timer); reject(new Error(message())); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function pollTask(ctx: Context, apiKey: string, taskId: string, outerSignal?: AbortSignal): Promise<MediaAsset[]> {
  const overallSignal = outerSignal
    ? AbortSignal.any([AbortSignal.timeout(TOTAL_TIMEOUT), outerSignal])
    : AbortSignal.timeout(TOTAL_TIMEOUT);
  const abortMessage = () => outerSignal?.aborted ? "已取消配音请求" : "配音任务处理超时，请稍后重试";
  const taskUrl = TASK_ENDPOINT + encodeURIComponent(taskId);
  while (true) {
    await delay(POLL_INTERVAL, overallSignal, abortMessage);
    let pollResponse: Response;
    try {
      pollResponse = await ctx.tool.fetch(taskUrl, {
        method: "GET",
        headers: { Authorization: "Bearer " + apiKey },
        signal: AbortSignal.any([overallSignal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
      });
    } catch (error) {
      if (overallSignal.aborted) throw new Error(abortMessage());
      const reason = error instanceof Error ? error.message : String(error);
      if (/timeout|timed out|aborted/i.test(reason)) throw new Error("查询配音任务超时，请稍后重试");
      throw new Error("查询配音任务失败：" + ctx.tool.errorMessage(error));
    }
    let payload: any = null;
    try {
      payload = await pollResponse.json();
    } catch {
      payload = null;
    }
    if (!pollResponse.ok) {
      const detail = payload !== null && typeof payload === "object"
        ? errorDetail(ctx, payload, "HTTP " + pollResponse.status)
        : "HTTP " + pollResponse.status;
      const failure = new Error("查询配音任务失败（HTTP " + pollResponse.status + "）：" + detail);
      if (pollResponse.status === 404 || pollResponse.status === 410) Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (!payload || typeof payload !== "object") throw new Error("配音任务查询返回内容无法解析");
    const status = typeof payload.status === "string" ? payload.status : "";
    if (status === "queued" || status === "in_progress") continue;
    if (status === "failed" || status === "cancelled" || status === "canceled") {
      const failure = new Error("配音失败：" + errorDetail(ctx, payload.error, "任务状态为 " + status));
      Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (payload.error) {
      const detail = errorDetail(ctx, payload.error, "任务执行失败");
      throw new Error("配音失败：" + detail);
    }
    if (status !== "completed") throw new Error("配音任务状态异常：" + (status || "未知"));
    const output = payload.output;
    const resultUrl = output && typeof output === "object" && typeof output.result_url === "string"
      ? output.result_url.trim()
      : "";
    if (!resultUrl) throw new Error("接口未返回配音结果视频");
    if (!isHttpUrl(resultUrl)) throw new Error("接口返回的配音结果地址无效");
    return [{ mediaType: "video", type: "url", url: resultUrl }];
  }
}

export default {
  id: "tokenhubWandDubbing",
  label: "腾讯云 TokenHub WAND AI 配音",
  version: "1.0.0",
  readme: "接入腾讯云大模型服务平台 TokenHub 的 WAND AI 配音（视频翻译配音）异步接口，支持 wand-dubbing-clone-v1 与 wand-dubbing-clone-v2。\n使用方式：选择视频节点上的 WAND AI 配音工具，模型会自动识别并翻译视频字幕与语音内容，以目标语言重新生成配音与字幕并输出翻译后的视频。\n输入视频支持 mp4、mov、m4v 格式，单个视频时长不超过 45 分钟；本工具通过工作区素材上传（Base64），单个视频大小不能超过 75 MB。\n源语言默认中文（zh），目标语言默认英语（en），可从文档支持的全部语种中选择。任务为异步执行，提交后自动轮询结果并返回配音视频。",
  rules: [
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off" },
      validate: [{ required: true, message: "请填写 TokenHub API Key", trigger: "blur" }],
    },
  ],
  models: [
    {
      id: "wand-dubbing-clone-v1",
      label: "WAND AI 配音",
      type: "tool",
      rules: [
        {
          type: "select",
          field: "srcLanguage",
          title: "源语言",
          value: "zh",
          options: [
            { label: "中文 (Chinese)", value: "zh" },
            { label: "英语 (English)", value: "en" },
            { label: "日语 (Japanese)", value: "ja" },
            { label: "德语 (German)", value: "de" },
            { label: "法语 (French)", value: "fr" },
            { label: "韩语 (Korean)", value: "ko" },
            { label: "俄语 (Russian)", value: "ru" },
            { label: "乌克兰语 (Ukrainian)", value: "uk" },
            { label: "葡萄牙语 (Portuguese)", value: "pt" },
            { label: "意大利语 (Italian)", value: "it" },
            { label: "西班牙语 (Spanish)", value: "es" },
            { label: "印度尼西亚语 (Indonesian)", value: "id" },
            { label: "荷兰语 (Dutch)", value: "nl" },
            { label: "土耳其语 (Turkish)", value: "tr" },
            { label: "菲律宾语 (Filipino)", value: "fil" },
            { label: "马来语 (Malay)", value: "ms" },
            { label: "希腊语 (Greek)", value: "el" },
            { label: "芬兰语 (Finnish)", value: "fi" },
            { label: "克罗地亚语 (Croatian)", value: "hr" },
            { label: "斯洛伐克语 (Slovak)", value: "sk" },
            { label: "波兰语 (Polish)", value: "pl" },
            { label: "瑞典语 (Swedish)", value: "sv" },
            { label: "印地语 (Hindi)", value: "hi" },
            { label: "保加利亚语 (Bulgarian)", value: "bg" },
            { label: "罗马尼亚语 (Romanian)", value: "ro" },
            { label: "阿拉伯语 (Arabic)", value: "ar" },
            { label: "捷克语 (Czech)", value: "cs" },
            { label: "丹麦语 (Danish)", value: "da" },
            { label: "泰米尔语 (Tamil)", value: "ta" },
            { label: "匈牙利语 (Hungarian)", value: "hun" },
            { label: "越南语 (Vietnamese)", value: "vi" },
            { label: "泰语 (Thai)", value: "th" },
            { label: "粤语 (Cantonese)", value: "yue" }
          ],
          props: { placeholder: "视频原始语言，默认中文" },
        },
        {
          type: "select",
          field: "dstLanguage",
          title: "目标语言",
          value: "en",
          options: [
            { label: "中文 (Chinese)", value: "zh" },
            { label: "英语 (English)", value: "en" },
            { label: "日语 (Japanese)", value: "ja" },
            { label: "德语 (German)", value: "de" },
            { label: "法语 (French)", value: "fr" },
            { label: "韩语 (Korean)", value: "ko" },
            { label: "俄语 (Russian)", value: "ru" },
            { label: "乌克兰语 (Ukrainian)", value: "uk" },
            { label: "葡萄牙语 (Portuguese)", value: "pt" },
            { label: "意大利语 (Italian)", value: "it" },
            { label: "西班牙语 (Spanish)", value: "es" },
            { label: "印度尼西亚语 (Indonesian)", value: "id" },
            { label: "荷兰语 (Dutch)", value: "nl" },
            { label: "土耳其语 (Turkish)", value: "tr" },
            { label: "菲律宾语 (Filipino)", value: "fil" },
            { label: "马来语 (Malay)", value: "ms" },
            { label: "希腊语 (Greek)", value: "el" },
            { label: "芬兰语 (Finnish)", value: "fi" },
            { label: "克罗地亚语 (Croatian)", value: "hr" },
            { label: "斯洛伐克语 (Slovak)", value: "sk" },
            { label: "波兰语 (Polish)", value: "pl" },
            { label: "瑞典语 (Swedish)", value: "sv" },
            { label: "印地语 (Hindi)", value: "hi" },
            { label: "保加利亚语 (Bulgarian)", value: "bg" },
            { label: "罗马尼亚语 (Romanian)", value: "ro" },
            { label: "阿拉伯语 (Arabic)", value: "ar" },
            { label: "捷克语 (Czech)", value: "cs" },
            { label: "丹麦语 (Danish)", value: "da" },
            { label: "泰米尔语 (Tamil)", value: "ta" },
            { label: "匈牙利语 (Hungarian)", value: "hun" },
            { label: "越南语 (Vietnamese)", value: "vi" },
            { label: "泰语 (Thai)", value: "th" },
            { label: "粤语 (Cantonese)", value: "yue" }
          ],
          props: { placeholder: "翻译配音后的目标语言，默认英语" },
        },
      ],
    },
    {
      id: "wand-dubbing-clone-v2",
      label: "WAND AI 配音（加强版）",
      type: "tool",
      rules: [
        {
          type: "select",
          field: "srcLanguage",
          title: "源语言",
          value: "zh",
          options: [
            { label: "中文 (Chinese)", value: "zh" },
            { label: "英语 (English)", value: "en" },
            { label: "日语 (Japanese)", value: "ja" },
            { label: "德语 (German)", value: "de" },
            { label: "法语 (French)", value: "fr" },
            { label: "韩语 (Korean)", value: "ko" },
            { label: "俄语 (Russian)", value: "ru" },
            { label: "乌克兰语 (Ukrainian)", value: "uk" },
            { label: "葡萄牙语 (Portuguese)", value: "pt" },
            { label: "意大利语 (Italian)", value: "it" },
            { label: "西班牙语 (Spanish)", value: "es" },
            { label: "印度尼西亚语 (Indonesian)", value: "id" },
            { label: "荷兰语 (Dutch)", value: "nl" },
            { label: "土耳其语 (Turkish)", value: "tr" },
            { label: "菲律宾语 (Filipino)", value: "fil" },
            { label: "马来语 (Malay)", value: "ms" },
            { label: "希腊语 (Greek)", value: "el" },
            { label: "芬兰语 (Finnish)", value: "fi" },
            { label: "克罗地亚语 (Croatian)", value: "hr" },
            { label: "斯洛伐克语 (Slovak)", value: "sk" },
            { label: "波兰语 (Polish)", value: "pl" },
            { label: "瑞典语 (Swedish)", value: "sv" },
            { label: "印地语 (Hindi)", value: "hi" },
            { label: "保加利亚语 (Bulgarian)", value: "bg" },
            { label: "罗马尼亚语 (Romanian)", value: "ro" },
            { label: "阿拉伯语 (Arabic)", value: "ar" },
            { label: "捷克语 (Czech)", value: "cs" },
            { label: "丹麦语 (Danish)", value: "da" },
            { label: "泰米尔语 (Tamil)", value: "ta" },
            { label: "匈牙利语 (Hungarian)", value: "hun" },
            { label: "越南语 (Vietnamese)", value: "vi" },
            { label: "泰语 (Thai)", value: "th" },
            { label: "粤语 (Cantonese)", value: "yue" }
          ],
          props: { placeholder: "视频原始语言，默认中文" },
        },
        {
          type: "select",
          field: "dstLanguage",
          title: "目标语言",
          value: "en",
          options: [
            { label: "中文 (Chinese)", value: "zh" },
            { label: "英语 (English)", value: "en" },
            { label: "日语 (Japanese)", value: "ja" },
            { label: "德语 (German)", value: "de" },
            { label: "法语 (French)", value: "fr" },
            { label: "韩语 (Korean)", value: "ko" },
            { label: "俄语 (Russian)", value: "ru" },
            { label: "乌克兰语 (Ukrainian)", value: "uk" },
            { label: "葡萄牙语 (Portuguese)", value: "pt" },
            { label: "意大利语 (Italian)", value: "it" },
            { label: "西班牙语 (Spanish)", value: "es" },
            { label: "印度尼西亚语 (Indonesian)", value: "id" },
            { label: "荷兰语 (Dutch)", value: "nl" },
            { label: "土耳其语 (Turkish)", value: "tr" },
            { label: "菲律宾语 (Filipino)", value: "fil" },
            { label: "马来语 (Malay)", value: "ms" },
            { label: "希腊语 (Greek)", value: "el" },
            { label: "芬兰语 (Finnish)", value: "fi" },
            { label: "克罗地亚语 (Croatian)", value: "hr" },
            { label: "斯洛伐克语 (Slovak)", value: "sk" },
            { label: "波兰语 (Polish)", value: "pl" },
            { label: "瑞典语 (Swedish)", value: "sv" },
            { label: "印地语 (Hindi)", value: "hi" },
            { label: "保加利亚语 (Bulgarian)", value: "bg" },
            { label: "罗马尼亚语 (Romanian)", value: "ro" },
            { label: "阿拉伯语 (Arabic)", value: "ar" },
            { label: "捷克语 (Czech)", value: "cs" },
            { label: "丹麦语 (Danish)", value: "da" },
            { label: "泰米尔语 (Tamil)", value: "ta" },
            { label: "匈牙利语 (Hungarian)", value: "hun" },
            { label: "越南语 (Vietnamese)", value: "vi" },
            { label: "泰语 (Thai)", value: "th" },
            { label: "粤语 (Cantonese)", value: "yue" }
          ],
          props: { placeholder: "翻译配音后的目标语言，默认英语" },
        },
      ],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请填写 API Key");
    if (request.model !== MODEL_V1 && request.model !== MODEL_V2) {
      throw new Error("不支持的模型：" + request.model);
    }
    if (request.images && request.images.length) throw new Error("AI 配音不支持参考图片");
    if (request.audios && request.audios.length) throw new Error("AI 配音不支持参考音频");
    if (request.voice !== undefined || request.speed !== undefined || request.volume !== undefined || request.pitch !== undefined
      || request.emotion !== undefined || request.language !== undefined || request.normalizeText !== undefined
      || request.format !== undefined || request.sampleRate !== undefined || request.bitrateKbps !== undefined) {
      throw new Error("AI 配音仅支持输入视频、源语言与目标语言，不支持音色、语速、音量、音调、情绪、语言、格式、采样率或码率参数");
    }
    const video = request.videos?.[0];
    if (!video) throw new Error("请选择要配音的视频素材");
    if (request.videos && request.videos.length > 1) throw new Error("AI 配音一次仅支持一个视频");
    const inputUrl = videoInputUrl(video);

    const other = request.other ?? {};
    for (const key of Object.keys(other)) {
      if (!ALLOWED_OTHER.has(key)) throw new Error("不支持的参数：" + key);
    }
    let srcLanguage = typeof other.srcLanguage === "string" ? other.srcLanguage.trim() : "";
    let dstLanguage = typeof other.dstLanguage === "string" ? other.dstLanguage.trim() : "";
    if (!srcLanguage) srcLanguage = "zh";
    if (!dstLanguage) dstLanguage = "en";
    if (!LANGUAGES.has(srcLanguage)) throw new Error("源语言参数无效：" + srcLanguage);
    if (!LANGUAGES.has(dstLanguage)) throw new Error("目标语言参数无效：" + dstLanguage);

    const body = {
      model: request.model,
      input_url: inputUrl,
      src_language: srcLanguage,
      dst_language: dstLanguage,
    };

    this.signal?.throwIfAborted();
    const outerSignal = this.signal;
    let submitResponse: Response;
    try {
      submitResponse = await this.tool.fetch(SUBMIT_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          outerSignal ? AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT), outerSignal]) : AbortSignal.timeout(REQUEST_TIMEOUT),
        ]),
      });
    } catch (error) {
      if (outerSignal?.aborted) throw new Error("已取消配音请求");
      const reason = error instanceof Error ? error.message : String(error);
      if (/timeout|timed out|aborted/i.test(reason)) throw new Error("配音任务提交超时，请稍后重试");
      throw new Error("配音请求失败：" + this.tool.errorMessage(error));
    }
    let submitted: any = null;
    try {
      submitted = await submitResponse.json();
    } catch {
      submitted = null;
    }
    if (!submitResponse.ok) {
      const detail = submitted !== null && typeof submitted === "object"
        ? errorDetail(this, submitted, "HTTP " + submitResponse.status)
        : "HTTP " + submitResponse.status;
      throw new Error("配音请求失败（HTTP " + submitResponse.status + "）：" + detail);
    }
    if (!submitted || typeof submitted !== "object") throw new Error("配音接口返回内容无法解析");
    if (submitted.error) throw new Error("配音失败：" + errorDetail(this, submitted.error, "未知错误"));
    const taskId = typeof submitted.id === "string" ? submitted.id.trim() : "";
    if (!taskId) throw new Error("配音接口未返回任务 ID");
    await this.saveTaskData?.({ taskId });
    return await pollTask(this, apiKey, taskId, outerSignal);
  },
  async resumeTask(this: Context, data: any): Promise<MediaAsset[]> {
    if (!data || typeof data !== "object" || typeof data.taskId !== "string" || !data.taskId.trim()) {
      throw new Error("配音任务恢复数据无效");
    }
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请填写 API Key");
    return await pollTask(this, apiKey, data.taskId.trim(), this.signal);
  },
};
