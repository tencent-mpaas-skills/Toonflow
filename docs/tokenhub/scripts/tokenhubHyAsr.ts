type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" | "text" };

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
  tool: {
    fetch: typeof fetch;
    errorMessage(value: unknown): string;
  };
};

const ENDPOINT = "https://tokenhub.tencentmaas.com/v1/tenlai/asrproxy/hy/sentence_recognition";
const MODEL = "hy-asr-3.0";
const REQUEST_TIMEOUT = 120000;
const MAX_BASE64_LENGTH = 3 * 1024 * 1024;

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}

function audioFormat(mimeType: string): string | null {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (mime === "audio/wav" || mime === "audio/x-wav" || mime === "audio/wave") return "wav";
  if (mime === "audio/mpeg" || mime === "audio/mp3") return "mp3";
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a") return "m4a";
  if (mime === "audio/aac") return "aac";
  if (mime === "audio/amr") return "amr";
  if (mime === "audio/silk") return "silk";
  if (mime === "audio/speex" || mime === "audio/x-speex") return "speex";
  if (mime === "audio/pcm" || mime === "audio/l16") return "pcm";
  return null;
}

function errorDetail(ctx: Context, value: unknown, fallback: string): string {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["message_zh", "message", "msg", "code", "type"]) {
      const item = record[key];
      if (typeof item === "string" && item.trim()) return item.trim();
    }
  }
  const text = ctx.tool.errorMessage(value);
  return text || fallback;
}

export default {
  id: "tokenhubHyAsr",
  label: "腾讯云 TokenHub WAND Hy ASR 3.0",
  version: "1.0.0",
  readme: "接入腾讯云大模型服务平台 TokenHub 的 Hy ASR 3.0 同步语音识别接口（hy-asr-3.0）。\n使用方式：在音频节点的工具中选择 WAND Hy ASR 3.0，自动提交当前音频并返回识别文本，生成新的文本节点。\n支持中英及粤语、东北话、河南话、陕西话、成都话等 20 种方言；输入音频支持 pcm、wav、mp3、silk、speex、m4a、aac、amr 格式，单次最长 60 秒，Base64 后的数据不能超过 3 MB。\n接口为同步调用，识别结果直接返回全文文本。",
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
      id: "hy-asr-3.0",
      label: "WAND Hy ASR 3.0",
      type: "tool",
      rules: [],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请填写 API Key");
    if (request.model !== MODEL) throw new Error("不支持的模型：" + request.model);
    if (request.images && request.images.length) throw new Error("语音识别不支持参考图片");
    if (request.videos && request.videos.length) throw new Error("语音识别不支持参考视频");
    if (request.voice !== undefined || request.speed !== undefined || request.volume !== undefined || request.pitch !== undefined
      || request.emotion !== undefined || request.language !== undefined || request.normalizeText !== undefined
      || request.format !== undefined || request.sampleRate !== undefined || request.bitrateKbps !== undefined) {
      throw new Error("语音识别仅接受待识别音频，不支持音色、语速、音量、音调、情绪、语言、格式、采样率或码率参数");
    }
    const audio = request.audios?.[0];
    if (!audio) throw new Error("请选择要识别的音频素材");
    if (request.audios && request.audios.length > 1) throw new Error("语音识别一次仅支持一个音频");
    if (request.other && Object.keys(request.other).length) throw new Error("不支持的参数：" + Object.keys(request.other)[0]);

    const format = audioFormat(audio.mimeType ?? "");
    if (!format) throw new Error("仅支持 pcm、wav、mp3、silk、speex、m4a、aac、amr 格式的音频");
    const body: Record<string, unknown> = {
      model: MODEL,
      voice_encode_format: format,
    };
    if (audio.type === "url") {
      if (!isHttpUrl(audio.url)) throw new Error("音频地址必须是公网可访问的 HTTP(S) 地址");
      body.source_type = 0;
      body.input_url = audio.url;
    } else {
      let data: string;
      if (audio.type === "base64") {
        data = audio.data.trim();
        const prefix = /^data:audio\/[a-z0-9.+-]+;base64,/i.exec(data);
        if (prefix) data = data.slice(prefix[0].length);
      } else if (audio.type === "binary" && ArrayBuffer.isView(audio.data)) {
        data = Buffer.from(audio.data).toString("base64");
      } else {
        throw new Error("不支持的音频输入格式");
      }
      data = data.replace(/\s/g, "");
      if (!data) throw new Error("音频内容为空");
      if (data.length > MAX_BASE64_LENGTH) throw new Error("音频过大，转为 Base64 后不能超过 3 MB（约 60 秒以内）");
      body.source_type = 1;
      body.data_len = Buffer.from(data, "base64").byteLength;
      body.data = data;
    }

    this.signal?.throwIfAborted();
    const outerSignal = this.signal;
    const requestSignal = outerSignal
      ? AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT), outerSignal])
      : AbortSignal.timeout(REQUEST_TIMEOUT);
    let response: Response;
    try {
      response = await this.tool.fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: requestSignal,
      });
    } catch (error) {
      if (outerSignal?.aborted) throw new Error("已取消语音识别请求");
      const reason = error instanceof Error ? error.message : String(error);
      if (/timeout|timed out|aborted/i.test(reason)) throw new Error("语音识别请求超时，请稍后重试");
      throw new Error("语音识别请求失败：" + this.tool.errorMessage(error));
    }
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const detail = payload !== null && typeof payload === "object"
        ? errorDetail(this, payload, "HTTP " + response.status)
        : "HTTP " + response.status;
      const failure = new Error("语音识别请求失败（HTTP " + response.status + "）：" + detail);
      if (response.status >= 400 && response.status < 500) Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (!payload || typeof payload !== "object") throw new Error("语音识别接口返回内容无法解析");
    if (payload.error) {
      const failure = new Error("语音识别失败：" + errorDetail(this, payload.error, "未知错误"));
      Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    const output = payload.output && typeof payload.output === "object" ? payload.output : payload;
    const status = typeof output.status === "string" ? output.status : typeof payload.status === "string" ? payload.status : "";
    if (status === "failed") {
      const failure = new Error("语音识别失败：" + errorDetail(this, output.error ?? payload.error, "任务执行失败"));
      Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (status && status !== "completed") {
      throw new Error("语音识别任务未完成，状态：" + status);
    }
    const text = typeof output.text === "string" ? output.text.trim() : "";
    if (!text) throw new Error("未识别到有效文本");
    return [{
      mediaType: "text",
      type: "base64",
      mimeType: "text/plain",
      data: Buffer.from(text, "utf8").toString("base64"),
    }];
  },
};
