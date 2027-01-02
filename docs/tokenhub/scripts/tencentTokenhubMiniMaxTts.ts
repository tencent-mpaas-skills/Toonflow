type AudioInput = {
  type?: string;
  data?: string | Uint8Array;
  url?: string;
  mimeType?: string;
  name?: string;
};

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  audios?: AudioInput[];
  images?: unknown[];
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

type MediaAsset = {
  mediaType: "audio";
  type: "binary";
  data: Uint8Array;
  mimeType: string;
};

type ProviderContext = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  tool: { fetch: typeof fetch };
};

const API_URL = "https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/sync_tts";
const CLONE_URL = "https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/sync_clone";
const CLONE_MODEL = "minimax-voice-clone";
const MODEL_ID = "minimax-speech-2.8-hd";
const MODELS = [
  "minimax-speech-2.8-hd",
  "minimax-speech-2.8-turbo",
  "minimax-speech-2.6-hd",
  "minimax-speech-2.6-turbo",
  "minimax-speech-02-hd",
  "minimax-speech-02-turbo",
];
const CLONE_MAX_BYTES = 20 * 1024 * 1024;
const CLONE_MIME_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4", "audio/x-m4a"];
const EMOTIONS = ["happy", "sad", "angry", "fearful", "disgusted", "surprised", "calm", "fluent", "whisper"];
const FORMAT_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  pcm: "audio/pcm",
  pcmu_raw: "audio/pcm",
  pcmu_wav: "audio/wav",
  opus: "audio/opus",
};
const SAMPLE_RATES = [8000, 16000, 22050, 24000, 32000, 44100];
const BITRATES_KBPS = [32, 64, 128, 256];

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function extractError(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const error = record.error;
  if (error && typeof error === "object") {
    const e = error as Record<string, unknown>;
    const parts = [e.message_zh, e.message].filter(
      (v): v is string => typeof v === "string" && v.trim() !== "",
    );
    const code = typeof e.code === "string" && e.code.trim() ? e.code.trim() : "";
    const text = parts.join(" / ");
    if (text && code) return text + "（" + code + "）";
    if (text) return text;
    if (code) return code;
  }
  if (typeof error === "string" && error.trim()) return error.trim();
  const base = record.base_resp;
  if (base && typeof base === "object") {
    const b = base as Record<string, unknown>;
    if (typeof b.status_code === "number" && b.status_code !== 0) {
      const msg = typeof b.status_msg === "string" && b.status_msg.trim() ? b.status_msg.trim() : "";
      return msg ? b.status_code + "：" + msg : String(b.status_code);
    }
  }
  if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
  return "";
}

// 参考音频先走音色复刻取 voice_id：不传试听文本，避免额外试听合成计费。
async function cloneVoiceFromAudio(
  apiKey: string,
  audios: AudioInput[],
  signal: AbortSignal | undefined,
  fetchFn: typeof fetch,
): Promise<string> {
  if (audios.length !== 1) throw new Error("参考音频只能提供一段");
  const audio = audios[0]!;
  const mimeType = typeof audio.mimeType === "string" ? audio.mimeType.split(";")[0]!.trim().toLowerCase() : "";
  if (mimeType && !CLONE_MIME_TYPES.includes(mimeType)) {
    throw new Error("参考音频仅支持 MP3、M4A 或 WAV 格式");
  }
  const body: Record<string, unknown> = {
    model: CLONE_MODEL,
    tts_model: MODEL_ID,
  };
  if (audio.type === "url") {
    if (typeof audio.url !== "string" || !/^https?:\/\//i.test(audio.url)) {
      throw new Error("参考音频地址无效");
    }
    body.audio_url = audio.url;
  } else if (audio.type === "base64") {
    const data = typeof audio.data === "string" ? audio.data.trim() : "";
    if (!data) throw new Error("参考音频内容为空");
    if (data.length > Math.ceil(CLONE_MAX_BYTES / 3) * 4 + 256) {
      throw new Error("参考音频不能超过 20MB");
    }
    body.audio_data = data;
  } else if (audio.type === "binary") {
    const bytes = audio.data;
    if (!bytes || typeof bytes !== "object" || typeof bytes.length !== "number" || bytes.length === 0) {
      throw new Error("参考音频内容为空");
    }
    if (bytes.length > CLONE_MAX_BYTES) throw new Error("参考音频不能超过 20MB");
    body.audio_data = bytesToBase64(bytes);
  } else {
    throw new Error("不支持的参考音频格式");
  }

  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(180000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchFn(CLONE_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: requestSignal,
    });
  } catch (error) {
    if (signal?.aborted) throw new Error("参考音频复刻已取消");
    if (timeout.aborted) throw new Error("参考音频复刻超时，请稍后重试");
    throw new Error("参考音频复刻请求失败：" + (error instanceof Error ? error.message : String(error)));
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const detail = extractError(payload) || "HTTP " + response.status;
    throw new Error("参考音频复刻请求失败（HTTP " + response.status + "）：" + detail);
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("参考音频复刻返回内容无法解析");
  }
  const result = payload as Record<string, unknown>;
  const baseResp = result.base_resp;
  if (baseResp && typeof baseResp === "object") {
    const statusCode = (baseResp as Record<string, unknown>).status_code;
    if (typeof statusCode === "number" && statusCode !== 0) {
      const detail = extractError(result);
      throw new Error("参考音频复刻失败" + (detail ? "：" + detail : ""));
    }
  }
  if (result.input_sensitive === true) {
    throw new Error("参考音频未通过内容安全风控，请更换素材后重试");
  }
  const voiceId = typeof result.voice_id === "string" ? result.voice_id.trim() : "";
  if (!voiceId) throw new Error("参考音频复刻未返回音色 ID");
  return voiceId;
}

export default {
  id: "tencentTokenhubMiniMaxTts",
  label: "腾讯云 TokenHub MiniMax 语音合成",
  version: "2.2.0",
  readme: "## 腾讯云 TokenHub MiniMax 同步语音合成\n\n接入腾讯云大模型服务平台 TokenHub 的 MiniMax-Speech 系列同步文字转语音接口（POST https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/sync_tts），一次请求直接返回合成好的音频。\n\n### 填写说明\n- **API Key**：在 TokenHub 控制台获取，仅保存在本机配置中。\n- **支持模型**：MiniMax-Speech-2.8-HD（minimax-speech-2.8-hd）、MiniMax-Speech-2.8-Turbo（minimax-speech-2.8-turbo）、MiniMax-Speech-2.6-HD（minimax-speech-2.6-hd）、MiniMax-Speech-2.6-Turbo（minimax-speech-2.6-turbo）、MiniMax-Speech-02-HD（minimax-speech-02-hd）、MiniMax-Speech-02-Turbo（minimax-speech-02-turbo）。2.8 系列为最新版本且支持语气词标签，Turbo 为极速版。\n- **音色 ID**：可在生成时填写音色，或在模型设置的「音色 ID（默认音色）」填写默认音色（如系统音色 Chinese (Mandarin)_Reliable_Executive，或你自己克隆/设计的音色 ID）。\n\n### 支持的能力\n- 待朗读文本长度需小于 10000 个字符；仅支持文字转语音，不支持参考图片或音频创作提示词。\n- 连接了参考音频时，会先用该参考音频调用音色复刻（minimax-voice-clone）取得 voice_id，再以该音色进行语音合成，并把生成的音色 ID 与该次合成音频保存到项目音色素材；未提供参考音频时必须填写音色 ID（可从已保存音色中选择并试听）。\n- 语种选择会映射为 language_boost（中文→Chinese、英文→English、auto→auto），让纯数字等歧义文本按所选语种朗读；不传区域码 zh-CN/en。\n- 语速 0.5–2（默认 1）；音量以 dB 表示，0 为原始音量，最大约 +20 dB；语调为 -12 到 12 的整数半音。\n- 情绪可选 happy、sad、angry、fearful、disgusted、surprised、calm、fluent、whisper（2.8 系列不支持 whisper）。\n- 音频格式可选 mp3（默认）、wav、flac、pcm、pcmu_raw、pcmu_wav、opus；采样率可选 8000、16000、22050、24000、32000、44100；码率可选 32、64、128、256 kbps（仅 mp3 生效）。",
  rules: [
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: {
        type: "password",
        showPassword: true,
        autocomplete: "off",
        placeholder: "腾讯云 TokenHub 控制台获取的 API Key",
      },
      validate: [{ required: true, message: "请填写 TokenHub API Key" }],
    },
  ],
  models: [
    {
      "id": "minimax-speech-2.8-hd",
      "label": "MiniMax-Speech-2.8-HD 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    },
    {
      "id": "minimax-speech-2.8-turbo",
      "label": "MiniMax-Speech-2.8-Turbo 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    },
    {
      "id": "minimax-speech-2.6-hd",
      "label": "MiniMax-Speech-2.6-HD 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    },
    {
      "id": "minimax-speech-2.6-turbo",
      "label": "MiniMax-Speech-2.6-Turbo 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    },
    {
      "id": "minimax-speech-02-hd",
      "label": "MiniMax-Speech-02-HD 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    },
    {
      "id": "minimax-speech-02-turbo",
      "label": "MiniMax-Speech-02-Turbo 同步语音合成",
      "type": "audio",
      "rules": [
        {
          "type": "input",
          "field": "voiceId",
          "title": "音色 ID（默认音色）",
          "value": "",
          "props": {
            "placeholder": "留空则使用生成时选择的音色"
          }
        }
      ]
    }
  ],
  async generateAudio(this: ProviderContext, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = typeof this.config.apiKey === "string" ? this.config.apiKey.trim() : "";
    if (!apiKey) throw new Error("请先在供应商配置中填写 TokenHub API Key");
    if (!request || !MODELS.includes(request.model)) {
      throw new Error("不支持的模型，可选：" + MODELS.join("、"));
    }
    const other = request.other ?? {};
    for (const key of Object.keys(other)) {
      if (key !== "voiceId") throw new Error("不支持的专属参数：" + key);
    }
    if (Array.isArray(request.images) && request.images.length > 0) {
      throw new Error("该模型仅支持文字转语音，不支持传入图片");
    }
    if (typeof request.prompt === "string" && request.prompt.trim() !== "") {
      throw new Error("该模型仅支持文字转语音，不支持音频创作提示词");
    }
    const text = typeof request.text === "string" ? request.text : "";
    if (text.trim() === "") throw new Error("请填写要朗读的文本");
    if (text.length >= 10000) throw new Error("待合成文本长度需小于 10000 个字符，请分段处理");

    const audios = Array.isArray(request.audios) ? request.audios : [];
    let voiceId = "";
    let clonedVoiceId = "";
    if (audios.length > 0) {
      voiceId = await cloneVoiceFromAudio(apiKey, audios, this.signal, this.tool.fetch);
      clonedVoiceId = voiceId;
    } else {
      const voiceFromRequest = typeof request.voice === "string" ? request.voice.trim() : "";
      const voiceFromOther = typeof other.voiceId === "string" ? other.voiceId.trim() : "";
      voiceId = voiceFromRequest || voiceFromOther;
      if (!voiceId) throw new Error("请填写音色 ID（模型设置或生成参数中的音色）");
    }

    let speed = 1;
    if (request.speed !== undefined) {
      if (
        typeof request.speed !== "number" ||
        !Number.isFinite(request.speed) ||
        request.speed < 0.5 ||
        request.speed > 2
      ) {
        throw new Error("语速需在 0.5 到 2 之间");
      }
      speed = request.speed;
    }

    let vol = 1;
    if (request.volume !== undefined) {
      if (typeof request.volume !== "number" || !Number.isFinite(request.volume)) {
        throw new Error("音量增益无效");
      }
      const computed = Math.pow(10, request.volume / 20);
      if (!(computed > 0.01 && computed <= 10)) {
        throw new Error("音量增益超出支持范围（最大约 +20 dB，且不宜过低）");
      }
      vol = Math.round(computed * 100) / 100;
    }

    let pitch = 0;
    if (request.pitch !== undefined) {
      if (
        typeof request.pitch !== "number" ||
        !Number.isInteger(request.pitch) ||
        request.pitch < -12 ||
        request.pitch > 12
      ) {
        throw new Error("语调需为 -12 到 12 之间的整数（半音）");
      }
      pitch = request.pitch;
    }

    let emotion: string | undefined;
    if (request.emotion !== undefined && request.emotion !== "") {
      if (typeof request.emotion !== "string" || !EMOTIONS.includes(request.emotion)) {
        throw new Error("不支持的情绪，可选：" + EMOTIONS.join("、"));
      }
      if (request.emotion === "whisper" && request.model.startsWith("minimax-speech-2.8")) {
        throw new Error("MiniMax-Speech-2.8 系列模型不支持 whisper（低语）情绪");
      }
      emotion = request.emotion;
    }

    // language_boost 传语言名称（TokenHub 不接受 zh-CN 这类区域码），让纯数字等歧义文本按所选语种朗读；未知语种不传。
    const languageBoostMap: Record<string, string> = {
      "zh-cn": "Chinese", "zh": "Chinese", "chinese": "Chinese",
      "en": "English", "en-us": "English", "en-gb": "English", "english": "English",
      "auto": "auto",
    };
    const languageBoost = typeof request.language === "string"
      ? languageBoostMap[request.language.trim().toLowerCase()]
      : undefined;

    if (request.normalizeText !== undefined && typeof request.normalizeText !== "boolean") {
      throw new Error("normalizeText 需为布尔值");
    }

    let format = "mp3";
    if (request.format !== undefined && request.format !== "") {
      if (typeof request.format !== "string") throw new Error("音频格式无效");
      const normalized = request.format.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(FORMAT_MIME, normalized)) {
        throw new Error("不支持的音频格式，可选：" + Object.keys(FORMAT_MIME).join("、"));
      }
      format = normalized;
    }

    let sampleRate = 32000;
    if (request.sampleRate !== undefined) {
      if (typeof request.sampleRate !== "number" || !SAMPLE_RATES.includes(request.sampleRate)) {
        throw new Error("不支持的采样率，可选：" + SAMPLE_RATES.join("、"));
      }
      sampleRate = request.sampleRate;
    }

    let bitrate = 128000;
    if (request.bitrateKbps !== undefined) {
      if (typeof request.bitrateKbps !== "number" || !BITRATES_KBPS.includes(request.bitrateKbps)) {
        throw new Error("不支持的码率，可选：32、64、128、256（kbps）");
      }
      bitrate = request.bitrateKbps * 1000;
    }

    const voiceSetting: Record<string, unknown> = {
      voice_id: voiceId,
      speed,
      vol,
      pitch,
    };
    if (emotion) voiceSetting.emotion = emotion;
    if (request.normalizeText !== undefined) voiceSetting.text_normalization = request.normalizeText;

    const payload: Record<string, unknown> = {
      model: request.model,
      text,
      voice_setting: voiceSetting,
      audio_setting: {
        sample_rate: sampleRate,
        bitrate,
        format,
        channel: 1,
      },
      output_format: "hex",
    };
    if (languageBoost) payload.language_boost = languageBoost;

    const timeout = AbortSignal.timeout(180000);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await this.tool.fetch(API_URL, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (error) {
      if (this.signal?.aborted) throw new Error("语音合成已取消");
      if (timeout.aborted) throw new Error("语音合成请求超时，请稍后重试");
      throw new Error("语音合成请求失败：" + (error instanceof Error ? error.message : String(error)));
    }

    let raw = "";
    try {
      raw = await response.text();
    } catch {
      if (this.signal?.aborted) throw new Error("语音合成已取消");
      raw = "";
    }
    let parsed: unknown = null;
    try {
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const detail = extractError(parsed);
      throw new Error("语音合成请求失败（HTTP " + response.status + "）" + (detail ? "：" + detail : ""));
    }
    if (!parsed || typeof parsed !== "object") {
      throw new Error("语音合成返回内容无法解析");
    }
    const body = parsed as Record<string, unknown>;
    if (body.error && (typeof body.error === "object" || typeof body.error === "string")) {
      const detail = extractError(body);
      throw new Error("语音合成失败" + (detail ? "：" + detail : ""));
    }
    const baseResp = body.base_resp;
    if (baseResp && typeof baseResp === "object") {
      const statusCode = (baseResp as Record<string, unknown>).status_code;
      if (typeof statusCode === "number" && statusCode !== 0) {
        const detail = extractError(body);
        throw new Error("语音合成失败" + (detail ? "：" + detail : ""));
      }
    }
    const data = body.data;
    const audio = data && typeof data === "object" ? (data as Record<string, unknown>).audio : undefined;
    if (typeof audio !== "string" || audio.trim() === "") {
      throw new Error("接口未返回合成音频，请稍后重试");
    }
    const hex = audio.trim();
    if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
      throw new Error("接口返回的音频数据无法识别");
    }
    const bytes = hexToBytes(hex);
    if (bytes.length === 0) throw new Error("接口返回的音频为空");
    this.signal?.throwIfAborted();
    return [{
      mediaType: "audio",
      type: "binary",
      data: bytes,
      mimeType: FORMAT_MIME[format],
      ...(clonedVoiceId ? { voiceId: clonedVoiceId } : {}),
    }];
  },
};
