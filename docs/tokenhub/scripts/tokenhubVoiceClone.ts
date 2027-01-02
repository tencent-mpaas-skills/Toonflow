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

const ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/sync_clone";
const CLONE_MODEL = "minimax-voice-clone";
const VOICE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{6,254}[A-Za-z0-9]$/;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}

export default {
  id: "tokenhubVoiceClone",
  label: "腾讯云 TokenHub MiniMax 音色复刻",
  version: "2.1.0",
  readme: "接入腾讯云大模型服务平台 TokenHub 的 MiniMax 同步音色复刻接口（minimax-voice-clone）。\n使用方式：上传一段参考音频（mp3 / m4a / wav，建议 10 秒至 5 分钟，不超过 20MB），填写试听文本，接口会复刻该音频的音色并返回试听音频。\n注意：接口返回的试听音频链接有效期约 24 小时，如需长期保存请及时下载；复刻得到的音色若 7 天内未正式使用会被系统删除。\n可选参数（在模型设置中填写）：ttsModel 试听用的 TTS 模型（默认 minimax-speech-2.8-hd），accuracy 样本比对相似度阈值（0~1），textValidation 参考音频的预期文本（不超过 200 字符）。\n音色 ID 可在「音色」一栏填写自定义值（8~256 位，英文字母开头，仅字母、数字、-、_，末位不可为 -/_）；不填则由平台自动生成。",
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
      id: "minimax-voice-clone",
      label: "MiniMax 音色复刻",
      type: "tool",
      audioOptions: { language: false, sampleRate: false, format: false },
      customVoice: true,
      rules: [
        {
          type: "input",
          field: "ttsModel",
          title: "试听 TTS 模型",
          value: "minimax-speech-2.8-hd",
          props: { placeholder: "默认 minimax-speech-2.8-hd" },
        },
        {
          type: "inputNumber",
          field: "accuracy",
          title: "相似度阈值",
          value: "",
          props: { min: 0, max: 1, step: 0.05, placeholder: "0~1，默认 0.7" },
        },
        {
          type: "input",
          field: "textValidation",
          title: "参考音频预期文本",
          value: "",
          props: { type: "textarea", placeholder: "可选，不超过 200 字符" },
        },
      ],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请填写 API Key");

    if (request.model !== "minimax-voice-clone") {
      throw new Error("不支持的模型：" + request.model);
    }

    if (request.images && request.images.length) {
      throw new Error("音色复刻不支持参考图片");
    }
    if (request.speed !== undefined || request.volume !== undefined || request.pitch !== undefined
      || request.emotion !== undefined || request.language !== undefined || request.normalizeText !== undefined
      || request.format !== undefined || request.sampleRate !== undefined || request.bitrateKbps !== undefined) {
      throw new Error("音色复刻仅支持试听文本、参考音频与音色 ID，不支持语速、音量、音调、情绪、语言、格式、采样率或码率参数");
    }

    if (!request.text || !request.text.trim()) {
      throw new Error("请填写试听文本（text），否则接口不会返回试听音频");
    }
    const text = request.text.trim();
    if (text.length > 1000) {
      throw new Error("试听文本不能超过 1000 个字符");
    }

    const audios = request.audios ?? [];
    if (audios.length !== 1) {
      throw new Error("音色复刻需要且只能上传一段参考音频");
    }
    const audio = audios[0];

    const other = request.other ?? {};
    const allowedOther = new Set(["ttsModel", "accuracy", "textValidation"]);
    for (const key of Object.keys(other)) {
      if (!allowedOther.has(key)) throw new Error("不支持的参数：" + key);
    }

    const body: Record<string, unknown> = {
      model: CLONE_MODEL,
      text,
      output_format: "url",
    };

    if (audio.type === "url") {
      if (!isHttpUrl(audio.url)) throw new Error("参考音频地址必须是有效的 HTTP(S) 链接");
      body.audio_url = audio.url;
    } else if (audio.type === "base64") {
      if (!audio.data || !audio.data.trim()) throw new Error("参考音频内容为空");
      const data = audio.data.trim();
      if (data.length > Math.ceil((20 * 1024 * 1024) / 3) * 4) {
        throw new Error("参考音频不能超过 20MB");
      }
      body.audio_data = data;
    } else if (audio.type === "binary") {
      if (!audio.data || audio.data.length === 0) throw new Error("参考音频内容为空");
      if (audio.data.length > 20 * 1024 * 1024) throw new Error("参考音频不能超过 20MB");
      body.audio_data = bytesToBase64(audio.data);
    } else {
      throw new Error("不支持的参考音频格式");
    }

    if (request.voice !== undefined && request.voice !== "") {
      const voiceId = request.voice.trim();
      if (!VOICE_ID_PATTERN.test(voiceId) || voiceId.length < 8 || voiceId.length > 256) {
        throw new Error("音色 ID 需为 8~256 位，英文字母开头，仅允许字母、数字、-、_，且末位不能为 - 或 _");
      }
      body.voice_id = voiceId;
    }

    if (typeof other.ttsModel === "string" && other.ttsModel.trim()) {
      body.tts_model = other.ttsModel.trim();
    } else if (other.ttsModel !== undefined && other.ttsModel !== "") {
      throw new Error("试听 TTS 模型参数无效");
    } else {
      body.tts_model = "minimax-speech-2.8-hd";
    }

    if (other.accuracy !== undefined && other.accuracy !== null && other.accuracy !== "") {
      const accuracy = Number(other.accuracy);
      if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1) {
        throw new Error("相似度阈值需为 0~1 之间的数字");
      }
      body.accuracy = accuracy;
    }

    const validationSource = audio.text && audio.text.trim()
      ? audio.text.trim()
      : typeof other.textValidation === "string" ? other.textValidation.trim() : "";
    if (validationSource) {
      if (validationSource.length > 200) throw new Error("参考音频的预期文本（text_validation）不能超过 200 个字符");
      body.text_validation = validationSource;
    }

    this.signal?.throwIfAborted();
    const signal = this.signal
      ? AbortSignal.any([AbortSignal.timeout(180000), this.signal])
      : AbortSignal.timeout(180000);

    let response: Response;
    try {
      response = await this.tool.fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (this.signal?.aborted) throw new Error("已取消音色复刻请求");
      const reason = error instanceof Error ? error.message : String(error);
      if (/timeout|timed out|aborted/i.test(reason)) {
        throw new Error("音色复刻请求超时，请稍后重试");
      }
      throw new Error("音色复刻请求失败：" + this.tool.errorMessage(error));
    }

    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const detail = payload !== null && typeof payload === "object"
        ? this.tool.errorMessage(payload)
        : "HTTP " + response.status;
      throw new Error("音色复刻请求失败（HTTP " + response.status + "）：" + detail);
    }

    if (!payload || typeof payload !== "object") {
      throw new Error("音色复刻接口返回内容无法解析");
    }

    const baseResp = payload.base_resp;
    if (baseResp && typeof baseResp === "object" && typeof baseResp.status_code === "number" && baseResp.status_code !== 0) {
      const message = typeof baseResp.status_msg === "string" && baseResp.status_msg
        ? baseResp.status_msg
        : "错误码 " + baseResp.status_code;
      throw new Error("音色复刻失败：" + message);
    }

    if (payload.input_sensitive === true) {
      throw new Error("输入音频或文本未通过内容安全风控，请更换素材后重试");
    }

    const demoAudio = payload.demo_audio;
    if (typeof demoAudio !== "string" || !demoAudio.trim()) {
      throw new Error("接口未返回试听音频");
    }
    const demoUrl = demoAudio.trim();
    if (!isHttpUrl(demoUrl)) {
      if (/^[A-Za-z0-9+/=]+$/.test(demoUrl)) {
        throw new Error("接口返回了非链接形式的试听音频，当前适配仅支持链接形式");
      }
      throw new Error("接口返回的试听音频地址无效");
    }

    const responseVoiceId = typeof payload.voice_id === "string" ? payload.voice_id.trim() : "";
    const resultVoiceId = responseVoiceId || (typeof request.voice === "string" ? request.voice.trim() : "");
    if (!resultVoiceId) {
      throw new Error("接口未返回音色 ID");
    }

    this.signal?.throwIfAborted();
    return [{ mediaType: "audio", type: "url", url: demoUrl, voiceId: resultVoiceId }];
  },
};
