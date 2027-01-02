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

const SUBMIT_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/async_design";
const TASK_ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/tasks/";
const DESIGN_MODEL = "minimax-voice-design";
const REQUEST_TIMEOUT = 30000;
const TOTAL_TIMEOUT = 180000;
const POLL_INTERVAL = 2000;
const MAX_PREVIEW_LENGTH = 500;
const GENDERS = new Set(["male", "female", "unknown"]);
const AGES = new Set(["child", "teenager", "youth", "middle_aged", "senior", "unknown"]);
const ALLOWED_OTHER = new Set(["previewText", "name", "description", "gender", "age", "languages", "labels", "scenes"]);

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}

function hasValue(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function stringList(value: unknown): string[] {
  const items = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/[,，\n]/)
      : [];
  return [...new Set(items.map(item => item.trim()).filter(Boolean))];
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

export default {
  id: "tokenhubVoiceDesign",
  label: "腾讯云 TokenHub MiniMax 音色设计",
  version: "1.0.0",
  readme: "接入腾讯云大模型服务平台 TokenHub 的 MiniMax 异步音色设计接口（minimax-voice-design）。\n使用方式：无需参考音频，用自然语言描述期望的音色（性别、年龄、音色特征、情绪、场景等），填写试听文本（最大 500 字符），提交后会轮询任务结果并返回试听音频与设计出的音色 ID。接口的 text 为可选参数（缺省不生成试听音频），本工具需要试听音频结果，因此试听文本需填写。\n注意：接口返回的试听音频链接有效期有限，请及时保存；设计得到的临时音色若 7 天内未正式调用会被系统删除。\n可选参数（在模型参数中填写，对应接口 voice_profile）：音色画像描述 description、性别 gender（male / female / unknown）、年龄段 age（child / teenager / youth / middle_aged / senior / unknown）、支持语言 languages（如 zh,en）、标签 labels（如 磁性,低沉）、场景 scenes（如 有声书,解说），留空则不传入。",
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
      id: "minimax-voice-design",
      label: "MiniMax 音色设计",
      type: "tool",
      audioOptions: { language: false, sampleRate: false, format: false },
      rules: [
        {
          type: "input",
          field: "previewText",
          title: "试听文本",
          value: "",
          props: { placeholder: "用于生成试听音频的文本，最大 500 字符" },
        },
        {
          type: "input",
          field: "name",
          title: "音色名称",
          value: "",
          props: { placeholder: "可选，同时作为音色画像名称与素材名称" },
        },
        {
          type: "input",
          field: "description",
          title: "音色画像描述",
          value: "",
          props: { placeholder: "可选，对应 voice_profile.description，留空不传入" },
        },
        {
          type: "select",
          field: "gender",
          title: "音色性别",
          value: "",
          options: [
            { label: "不指定", value: "" },
            { label: "男", value: "male" },
            { label: "女", value: "female" },
            { label: "未知", value: "unknown" },
          ],
          props: { placeholder: "不指定（由模型决定）" },
        },
        {
          type: "select",
          field: "age",
          title: "年龄段",
          value: "",
          options: [
            { label: "不指定", value: "" },
            { label: "儿童", value: "child" },
            { label: "青少年", value: "teenager" },
            { label: "青年", value: "youth" },
            { label: "中年", value: "middle_aged" },
            { label: "老年", value: "senior" },
            { label: "未知", value: "unknown" },
          ],
          props: { placeholder: "不指定（由模型决定）" },
        },
        {
          type: "input",
          field: "languages",
          title: "支持语言",
          value: "",
          props: { placeholder: "如 zh,en（英文逗号分隔，留空不指定）" },
        },
        {
          type: "input",
          field: "labels",
          title: "音色标签",
          value: "",
          props: { placeholder: "如 磁性,低沉（英文逗号分隔，留空不指定）" },
        },
        {
          type: "input",
          field: "scenes",
          title: "适用场景",
          value: "",
          props: { placeholder: "如 有声书,解说（英文逗号分隔，留空不指定）" },
        },
      ],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = this.config.apiKey?.trim();
    if (!apiKey) throw new Error("请填写 API Key");

    if (request.model !== DESIGN_MODEL) {
      throw new Error("不支持的模型：" + request.model);
    }

    if (request.images && request.images.length) {
      throw new Error("音色设计不支持参考图片");
    }
    if (request.audios && request.audios.length) {
      throw new Error("音色设计无需参考音频，请直接使用音色描述生成音色");
    }
    if (hasValue(request.voice)) {
      throw new Error("音色设计不支持自定义音色 ID");
    }
    if (request.speed !== undefined || request.volume !== undefined || request.pitch !== undefined
      || request.emotion !== undefined || request.language !== undefined || request.normalizeText !== undefined
      || request.format !== undefined || request.sampleRate !== undefined || request.bitrateKbps !== undefined) {
      throw new Error("音色设计仅支持音色描述、试听文本与音色画像，不支持语速、音量、音调、情绪、语言、格式、采样率或码率参数");
    }

    // 服务端把客户端提示词映射到 request.text，音色描述面板的提示词即音色描述（接口 prompt）。
    const description = typeof request.text === "string" ? request.text.trim() : "";
    if (!description) {
      throw new Error("请填写音色描述");
    }

    const other = request.other ?? {};
    for (const key of Object.keys(other)) {
      if (!ALLOWED_OTHER.has(key)) throw new Error("不支持的参数：" + key);
    }

    const previewText = typeof other.previewText === "string" ? other.previewText.trim() : "";
    if (!previewText) {
      throw new Error("请填写试听文本（接口 text 缺省时不生成试听音频，无法生成试听结果）");
    }
    if (previewText.length > MAX_PREVIEW_LENGTH) {
      throw new Error("试听文本不能超过 " + MAX_PREVIEW_LENGTH + " 个字符");
    }

    const body: Record<string, unknown> = {
      model: DESIGN_MODEL,
      prompt: description,
      text: previewText,
    };

    const profile: Record<string, unknown> = {};
    if (hasValue(other.name)) {
      profile.name = String(other.name).trim();
    }
    if (hasValue(other.description)) {
      profile.description = String(other.description).trim();
    }
    if (hasValue(other.gender)) {
      const gender = String(other.gender).trim();
      if (!GENDERS.has(gender)) throw new Error("音色性别参数无效，可选值：male / female / unknown");
      profile.gender = gender;
    }
    if (hasValue(other.age)) {
      const age = String(other.age).trim();
      if (!AGES.has(age)) throw new Error("年龄段参数无效，可选值：child / teenager / youth / middle_aged / senior / unknown");
      profile.age = age;
    }
    const languages = stringList(other.languages);
    if (languages.length) profile.languages = languages;
    const labels = stringList(other.labels);
    if (labels.length) profile.labels = labels;
    const scenes = stringList(other.scenes);
    if (scenes.length) profile.scenes = scenes;
    if (Object.keys(profile).length) body.voice_profile = profile;

    this.signal?.throwIfAborted();
    const outerSignal = this.signal;
    const overallSignal = outerSignal
      ? AbortSignal.any([AbortSignal.timeout(TOTAL_TIMEOUT), outerSignal])
      : AbortSignal.timeout(TOTAL_TIMEOUT);
    const abortMessage = () => outerSignal?.aborted ? "已取消音色设计请求" : "音色设计任务超时，请稍后重试";

    const headers = {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    };

    let submitResponse: Response;
    try {
      submitResponse = await this.tool.fetch(SUBMIT_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.any([overallSignal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
      });
    } catch (error) {
      if (overallSignal.aborted) throw new Error(abortMessage());
      const reason = error instanceof Error ? error.message : String(error);
      if (/timeout|timed out|aborted/i.test(reason)) {
        throw new Error("音色设计请求超时，请稍后重试");
      }
      throw new Error("音色设计请求失败：" + this.tool.errorMessage(error));
    }

    let submitted: any = null;
    try {
      submitted = await submitResponse.json();
    } catch {
      submitted = null;
    }

    if (!submitResponse.ok) {
      const detail = submitted !== null && typeof submitted === "object"
        ? this.tool.errorMessage(submitted)
        : "HTTP " + submitResponse.status;
      throw new Error("音色设计请求失败（HTTP " + submitResponse.status + "）：" + detail);
    }
    if (!submitted || typeof submitted !== "object") {
      throw new Error("音色设计接口返回内容无法解析");
    }
    if (submitted.error) {
      const detail = this.tool.errorMessage(submitted) || "未知错误";
      throw new Error("音色设计失败：" + detail);
    }
    const baseResp = submitted.base_resp;
    if (baseResp && typeof baseResp === "object" && typeof baseResp.status_code === "number" && baseResp.status_code !== 0) {
      const message = typeof baseResp.status_msg === "string" && baseResp.status_msg
        ? baseResp.status_msg
        : "错误码 " + baseResp.status_code;
      throw new Error("音色设计失败：" + message);
    }
    const taskId = typeof submitted.id === "string" ? submitted.id.trim() : "";
    if (!taskId) {
      throw new Error("音色设计接口未返回任务 ID");
    }

    const taskUrl = TASK_ENDPOINT + encodeURIComponent(taskId);
    while (true) {
      await delay(POLL_INTERVAL, overallSignal, abortMessage);
      let pollResponse: Response;
      try {
        pollResponse = await this.tool.fetch(taskUrl, {
          method: "GET",
          headers: { Authorization: "Bearer " + apiKey },
          signal: AbortSignal.any([overallSignal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
        });
      } catch (error) {
        if (overallSignal.aborted) throw new Error(abortMessage());
        const reason = error instanceof Error ? error.message : String(error);
        if (/timeout|timed out|aborted/i.test(reason)) {
          throw new Error("查询音色设计任务超时，请稍后重试");
        }
        throw new Error("查询音色设计任务失败：" + this.tool.errorMessage(error));
      }

      let payload: any = null;
      try {
        payload = await pollResponse.json();
      } catch {
        payload = null;
      }

      if (!pollResponse.ok) {
        const detail = payload !== null && typeof payload === "object"
          ? this.tool.errorMessage(payload)
          : "HTTP " + pollResponse.status;
        throw new Error("查询音色设计任务失败（HTTP " + pollResponse.status + "）：" + detail);
      }
      if (!payload || typeof payload !== "object") {
        throw new Error("音色设计任务查询返回内容无法解析");
      }
      if (payload.error) {
        const detail = this.tool.errorMessage(payload) || "任务执行失败";
        throw new Error("音色设计失败：" + detail);
      }

      const status = typeof payload.status === "string" ? payload.status : "";
      if (status === "queued" || status === "in_progress") continue;
      if (status !== "completed") {
        throw new Error("音色设计任务未完成，状态：" + (status || "未知"));
      }

      const output = payload.output;
      if (!output || typeof output !== "object") {
        throw new Error("音色设计任务缺少结果");
      }
      const outputBase = output.base_resp;
      if (outputBase && typeof outputBase === "object" && typeof outputBase.status_code === "number" && outputBase.status_code !== 0) {
        const message = typeof outputBase.status_msg === "string" && outputBase.status_msg
          ? outputBase.status_msg
          : "错误码 " + outputBase.status_code;
        throw new Error("音色设计失败：" + message);
      }

      const audioUrl = typeof output.audio_url === "string" ? output.audio_url.trim() : "";
      if (!audioUrl) {
        throw new Error("接口未返回试听音频");
      }
      if (!isHttpUrl(audioUrl)) {
        throw new Error("接口返回的试听音频地址无效");
      }
      const voiceId = typeof output.voice_id === "string" ? output.voice_id.trim() : "";
      if (!voiceId) {
        throw new Error("接口未返回音色 ID");
      }

      this.signal?.throwIfAborted();
      return [{ mediaType: "audio", type: "url", url: audioUrl, voiceId }];
    }
  },
};
