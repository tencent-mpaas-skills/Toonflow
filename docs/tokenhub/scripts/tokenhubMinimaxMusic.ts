type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "audio" };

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

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  tool: { fetch: typeof globalThis.fetch };
};

const API_URL = "https://tokenhub.tencentmaas.com/v1/wand/minimax-music/generation";
const MODELS = ["minimax-music-v3.0", "minimax-music-v2.6"];
const MAX_PROMPT_LENGTH = 2000;
const MAX_LYRICS_LENGTH = 3500;
const SAMPLE_RATES = [44100, 48000, 32000, 24000, 16000];
const BITRATES = [256000, 128000, 64000];
const ALLOWED_OTHER = ["musicMode", "prompt", "lyrics", "sampleRate", "bitrate", "audioFormat", "aigcWatermark", "stylePrompt", "outputFormat"];
const REQUEST_TIMEOUT_MS = 300000;
const MIME_BY_FORMAT: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  pcm: "audio/pcm",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/opus",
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

function readApiKey(ctx: Context): string {
  const key = typeof ctx.config?.apiKey === "string" ? ctx.config.apiKey.trim() : "";
  if (!key) throw new Error("请先在供应商设置中填写 API Key");
  return key;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function describeError(data: unknown, raw: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const base = obj.base_resp;
    if (base && typeof base === "object") {
      const b = base as Record<string, unknown>;
      const msg = typeof b.status_msg === "string" ? b.status_msg.trim() : "";
      if (typeof b.status_code === "number" && b.status_code !== 0) {
        return msg ? `${b.status_code}：${msg}` : String(b.status_code);
      }
    }
    const error = obj.error;
    if (typeof error === "string" && error.trim()) return error.trim();
    if (error && typeof error === "object") {
      const e = error as Record<string, unknown>;
      const message = typeof e.message === "string" ? e.message.trim() : typeof e.message_zh === "string" ? e.message_zh.trim() : "";
      const code = e.code !== undefined && e.code !== null ? String(e.code) : "";
      if (message || code) return [message, code ? `(${code})` : ""].filter(Boolean).join(" ");
    }
    for (const key of ["message", "msg", "status_msg"]) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "未知错误";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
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

function readMainText(request: AudioRequest): string {
  if (typeof request.text === "string") return request.text;
  if (typeof request.prompt === "string") return request.prompt;
  return "";
}

function buildPayload(request: AudioRequest): Record<string, unknown> {
  const other = readOther(request);
  if (!request || !MODELS.includes(request.model)) throw new Error("不支持的模型，可选：" + MODELS.join("、"));
  if ((request.images?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0) {
    throw new Error("MiniMax 音乐生成仅支持文本输入，不支持参考图片、视频或音频");
  }
  for (const key of ["voice", "speed", "volume", "pitch", "language", "format", "sampleRate"] as const) {
    if ((request as Record<string, unknown>)[key] !== undefined) throw new Error("MiniMax 音乐生成不支持语音合成参数：" + key);
  }

  const rawMode = other.musicMode === undefined ? "auto" : other.musicMode;
  if (rawMode !== "custom" && rawMode !== "auto" && rawMode !== "instrumental") {
    throw new Error("不支持的创作模式，可选：custom（自定义歌词）、auto（自动写词）、instrumental（纯音乐）");
  }
  const promptRaw = other.prompt === undefined ? "" : other.prompt;
  if (typeof promptRaw !== "string") throw new Error("prompt 必须为字符串");
  const lyricsRaw = other.lyrics === undefined ? "" : other.lyrics;
  if (typeof lyricsRaw !== "string") throw new Error("lyrics 必须为字符串");
  const legacyStylePrompt = typeof other.stylePrompt === "string" ? other.stylePrompt : "";
  const mainText = readMainText(request);
  let prompt = promptRaw.trim() ? promptRaw : legacyStylePrompt;
  let lyrics = lyricsRaw;
  if (rawMode === "custom") {
    if (!lyrics.trim() && mainText.trim()) lyrics = mainText;
    if (!lyrics.trim()) throw new Error("自定义歌词模式需要填写歌词（lyrics）");
    if (lyrics.length > MAX_LYRICS_LENGTH) throw new Error(`歌词不能超过 ${MAX_LYRICS_LENGTH} 个字符`);
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error(`提示词不能超过 ${MAX_PROMPT_LENGTH} 个字符`);
  } else {
    if (!prompt.trim() && mainText.trim()) prompt = mainText;
    if (!prompt.trim()) throw new Error(rawMode === "instrumental" ? "纯音乐模式需要填写提示词（prompt）" : "自动写词模式需要填写提示词（prompt）");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error(`提示词不能超过 ${MAX_PROMPT_LENGTH} 个字符`);
    lyrics = "";
  }

  const sampleRate = other.sampleRate === undefined ? 44100 : other.sampleRate;
  if (typeof sampleRate !== "number" || !SAMPLE_RATES.includes(sampleRate)) {
    throw new Error("不支持的采样率，可选：" + SAMPLE_RATES.join("、"));
  }
  const bitrate = other.bitrate === undefined ? 256000 : other.bitrate;
  if (typeof bitrate !== "number" || !BITRATES.includes(bitrate)) {
    throw new Error("不支持的码率，可选：" + BITRATES.join("、"));
  }
  const rawFormat = other.audioFormat === undefined ? "mp3" : other.audioFormat;
  if (typeof rawFormat !== "string" || !["mp3", "wav"].includes(rawFormat.trim().toLowerCase())) {
    throw new Error("音频格式仅支持 mp3 或 wav");
  }
  const audioFormat = rawFormat.trim().toLowerCase();
  const watermark = other.aigcWatermark === undefined ? false : other.aigcWatermark;
  if (typeof watermark !== "boolean") throw new Error("aigcWatermark 必须为布尔值");

  const payload: Record<string, unknown> = {
    model: request.model,
    output_format: "url",
    audio_setting: { sample_rate: sampleRate, bitrate, format: audioFormat },
    aigc_watermark: watermark,
  };
  if (rawMode === "custom") {
    payload.lyrics = lyrics;
    if (prompt.trim()) payload.prompt = prompt;
  } else {
    payload.prompt = prompt;
    if (rawMode === "auto") payload.lyrics_optimizer = true;
    if (rawMode === "instrumental") payload.is_instrumental = true;
  }
  return payload;
}

export default {
  id: "tokenhubMinimaxMusic",
  label: "腾讯云 TokenHub MiniMax 音乐生成",
  version: "1.1.1",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · MiniMax 音乐生成适配说明

- 接口：POST https://tokenhub.tencentmaas.com/v1/wand/minimax-music/generation（同步调用，一次返回生成结果）
- 模型：MiniMax-Music-v3.0（minimax-music-v3.0）、MiniMax-Music-v2.6（minimax-music-v2.6）
- 创作模式：
  - 自定义歌词：lyrics 必填（最多 3500 字符，支持 [Intro] / [Verse] / [Chorus] 等结构标签），prompt 可选（最多 2000 字符）；参数面板提供提示词和歌词两个输入框。
  - 自动写词：prompt 必填（最多 2000 字符），传 lyrics_optimizer=true，lyrics 留空；参数面板只有提示词输入框。
  - 纯音乐：prompt 必填（最多 2000 字符），传 is_instrumental=true，无需 lyrics；参数面板只有提示词输入框。
- 其他参数：固定使用 url 方式返回，由平台下载后保存到项目素材；音频格式可选 mp3 或 wav（默认 mp3）；采样率、码率（可选 256000 / 128000 / 64000，默认 256000）对应 audio_setting；可选音频末尾添加水印。
- 该模型仅支持文本创作，不支持参考图片、视频或音频输入。`,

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
      "id": "minimax-music-v3.0",
      "label": "MiniMax-Music-v3.0",
      "type": "audio",
      "mode": ["text"],
      "rules": [
        {
          "type": "select",
          "field": "musicMode",
          "title": "创作模式",
          "value": "auto",
          "options": [
            { "label": "自动写词（prompt 描述歌曲主题）", "value": "auto" },
            { "label": "自定义歌词（lyrics 必填，prompt 可选）", "value": "custom" },
            { "label": "纯音乐（prompt 必填）", "value": "instrumental" }
          ]
        },
        {
          "type": "input",
          "field": "prompt",
          "title": "提示词（最多 2000 字符）",
          "value": "",
          "props": { "type": "textarea", "rows": 2, "maxlength": 2000, "placeholder": "描述歌曲主题、风格、情绪或画面感" }
        },
        {
          "type": "input",
          "field": "lyrics",
          "title": "歌词（自定义歌词模式必填，最多 3500 字符）",
          "value": "",
          "props": { "type": "textarea", "rows": 6, "maxlength": 3500, "placeholder": "支持 [Intro] / [Verse] / [Chorus] 等段落标签" }
        },
        {
          "type": "select",
          "field": "audioFormat",
          "title": "音频格式",
          "value": "mp3",
          "options": [
            { "label": "MP3", "value": "mp3" },
            { "label": "WAV", "value": "wav" }
          ]
        },
        {
          "type": "select",
          "field": "sampleRate",
          "title": "采样率（Hz）",
          "value": 44100,
          "options": [
            { "label": "44100 Hz", "value": 44100 },
            { "label": "48000 Hz", "value": 48000 },
            { "label": "32000 Hz", "value": 32000 },
            { "label": "24000 Hz", "value": 24000 },
            { "label": "16000 Hz", "value": 16000 }
          ]
        },
        {
          "type": "select",
          "field": "bitrate",
          "title": "码率（bps）",
          "value": 256000,
          "options": [
            { "label": "256 kbps（256000）", "value": 256000 },
            { "label": "128 kbps（128000）", "value": 128000 },
            { "label": "64 kbps（64000）", "value": 64000 }
          ]
        },
        { "type": "switch", "field": "aigcWatermark", "title": "音频末尾添加水印", "value": false }
      ]
    },
    {
      "id": "minimax-music-v2.6",
      "label": "MiniMax-Music-v2.6",
      "type": "audio",
      "mode": ["text"],
      "rules": [
        {
          "type": "select",
          "field": "musicMode",
          "title": "创作模式",
          "value": "auto",
          "options": [
            { "label": "自动写词（prompt 描述歌曲主题）", "value": "auto" },
            { "label": "自定义歌词（lyrics 必填，prompt 可选）", "value": "custom" },
            { "label": "纯音乐（prompt 必填）", "value": "instrumental" }
          ]
        },
        {
          "type": "input",
          "field": "prompt",
          "title": "提示词（最多 2000 字符）",
          "value": "",
          "props": { "type": "textarea", "rows": 2, "maxlength": 2000, "placeholder": "描述歌曲主题、风格、情绪或画面感" }
        },
        {
          "type": "input",
          "field": "lyrics",
          "title": "歌词（自定义歌词模式必填，最多 3500 字符）",
          "value": "",
          "props": { "type": "textarea", "rows": 6, "maxlength": 3500, "placeholder": "支持 [Intro] / [Verse] / [Chorus] 等段落标签" }
        },
        {
          "type": "select",
          "field": "audioFormat",
          "title": "音频格式",
          "value": "mp3",
          "options": [
            { "label": "MP3", "value": "mp3" },
            { "label": "WAV", "value": "wav" }
          ]
        },
        {
          "type": "select",
          "field": "sampleRate",
          "title": "采样率（Hz）",
          "value": 44100,
          "options": [
            { "label": "44100 Hz", "value": 44100 },
            { "label": "48000 Hz", "value": 48000 },
            { "label": "32000 Hz", "value": 32000 },
            { "label": "24000 Hz", "value": 24000 },
            { "label": "16000 Hz", "value": 16000 }
          ]
        },
        {
          "type": "select",
          "field": "bitrate",
          "title": "码率（bps）",
          "value": 256000,
          "options": [
            { "label": "256 kbps（256000）", "value": 256000 },
            { "label": "128 kbps（128000）", "value": 128000 },
            { "label": "64 kbps（64000）", "value": 64000 }
          ]
        },
        { "type": "switch", "field": "aigcWatermark", "title": "音频末尾添加水印", "value": false }
      ]
    }
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const payload = buildPayload(request);
    const format = String((payload.audio_setting as Record<string, unknown>).format || "mp3").toLowerCase();
    const outputFormat = "url";
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await this.tool.fetch(API_URL, {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (error) {
      if (this.signal?.aborted) throw new Error("音乐生成已取消");
      if (timeout.aborted) throw new Error("音乐生成请求超时，请稍后重试");
      throw new Error("音乐生成请求失败：" + (error instanceof Error ? error.message : String(error)));
    }
    let raw = "";
    try {
      raw = await response.text();
    } catch {
      if (this.signal?.aborted) throw new Error("音乐生成已取消");
      raw = "";
    }
    let parsed: unknown = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
    if (!response.ok) {
      throw new Error(`音乐生成失败（HTTP ${response.status}）：${describeError(parsed, raw)}`);
    }
    if (!parsed || typeof parsed !== "object") throw new Error("音乐生成返回内容无法解析");
    const body = parsed as Record<string, unknown>;
    const base = body.base_resp;
    if (base && typeof base === "object" && typeof (base as Record<string, unknown>).status_code === "number"
      && (base as Record<string, unknown>).status_code !== 0) {
      throw new Error("音乐生成失败：" + describeError(body, raw));
    }
    if (body.error) throw new Error("音乐生成失败：" + describeError(body, raw));
    const data = body.data;
    const audio = data && typeof data === "object" ? (data as Record<string, unknown>).audio : undefined;
    if (typeof audio !== "string" || !audio.trim()) throw new Error("接口未返回生成音频：" + describeError(body, raw));
    const value = audio.trim();
    if (/^https?:\/\//i.test(value)) {
      return [{
        mediaType: "audio",
        type: "url",
        url: value,
        mimeType: MIME_BY_FORMAT[format] ?? "audio/mpeg",
      }];
    }
    if (outputFormat === "url") throw new Error("接口返回的音频链接无效");
    if (value.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(value)) throw new Error("接口返回的音频数据无法识别");
    const bytes = hexToBytes(value);
    if (!bytes.length) throw new Error("接口返回的音频为空");
    this.signal?.throwIfAborted();
    return [{
      mediaType: "audio",
      type: "binary",
      data: bytes,
      mimeType: MIME_BY_FORMAT[format] ?? "audio/mpeg",
    }];
  },
};
