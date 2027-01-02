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

const API_BASE = "https://tokenhub.tencentmaas.com/v1/wand/mureka-music/";
const MODELS = ["mureka-music-v9", "mureka-music-v9.5"];
const STYLES = ["pop", "rock", "jazz", "r&b", "edm", "ambient", "folk", "latin", "k-pop", "j-pop", "house", "gospel", "lo-fi"];
const ALLOWED_V9 = ["musicMode", "prompt", "lyrics", "gender", "n", "styles", "duration", "stylePrompt"];
const ALLOWED_V95 = [...ALLOWED_V9];
const REQUEST_TIMEOUT_MS = 300000;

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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function mediaToUrl(input: MediaInput, label: string): string {
  if (!input || typeof input !== "object") throw new Error(label + "内容无效");
  if (input.type === "url") {
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (!/^https?:\/\//i.test(url)) throw new Error(label + "链接无效，需要 http/https 链接");
    return url;
  }
  if (input.type === "base64") {
    const raw = typeof input.data === "string" ? input.data.trim() : "";
    if (!raw) throw new Error(label + "内容为空");
    const mime = typeof input.mimeType === "string" && input.mimeType.trim() ? input.mimeType.split(";")[0]!.trim() : "application/octet-stream";
    if (/^data:[^;]+;base64,/i.test(raw)) return raw;
    return `data:${mime};base64,${raw}`;
  }
  if (input.type === "binary") {
    if (!input.data || typeof input.data.length !== "number" || !input.data.length) throw new Error(label + "内容为空");
    const mime = typeof input.mimeType === "string" && input.mimeType.trim() ? input.mimeType.split(";")[0]!.trim() : "application/octet-stream";
    return `data:${mime};base64,${bytesToBase64(input.data)}`;
  }
  throw new Error(label + "格式无效");
}

function describeError(data: unknown, raw: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const reason = obj.failed_reason;
    if (typeof reason === "string" && reason.trim()) return reason.trim();
    const error = obj.error;
    if (typeof error === "string" && error.trim()) return error.trim();
    if (error && typeof error === "object") {
      const e = error as Record<string, unknown>;
      const message = typeof e.message === "string" ? e.message.trim() : "";
      const code = e.code !== undefined && e.code !== null ? String(e.code) : "";
      if (message || code) return [message, code ? `(${code})` : ""].filter(Boolean).join(" ");
    }
    for (const key of ["message", "msg", "detail", "failedReason"]) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "未知错误";
  return trimmed.length > 300 ? trimmed.slice(0, 300) + "…" : trimmed;
}

function readOther(request: AudioRequest, model: string): Record<string, unknown> {
  const other = request.other;
  if (other === undefined) return {};
  if (!other || typeof other !== "object" || Array.isArray(other)) throw new Error("other 必须为对象");
  const allowed = model === "mureka-music-v9.5" ? ALLOWED_V95 : ALLOWED_V9;
  for (const key of Object.keys(other)) {
    if (!allowed.includes(key)) throw new Error("不支持的专属参数：" + key);
  }
  return other;
}

function readString(other: Record<string, unknown>, key: string): string {
  const value = other[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(key + " 必须为字符串");
  return value.trim();
}

function readUrlField(other: Record<string, unknown>, key: string, label: string): string {
  const value = readString(other, key);
  if (!value) return "";
  if (value.length > 4096) throw new Error(label + "过长");
  if (!/^https?:\/\//i.test(value)) throw new Error(label + "需为 http/https 链接");
  return value;
}

function hasMedia(request: AudioRequest): boolean {
  return (request.images?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0;
}

function checkNoCommonTts(request: AudioRequest): void {
  for (const key of ["voice", "speed", "volume", "pitch", "language", "format", "sampleRate"] as const) {
    if ((request as Record<string, unknown>)[key] !== undefined) throw new Error("Mureka 音乐生成不支持语音合成参数：" + key);
  }
}

function buildPayload(request: AudioRequest): { endpoint: string; payload: Record<string, unknown> } {
  checkNoCommonTts(request);
  if (!request || !MODELS.includes(request.model)) throw new Error("不支持的模型，可选：" + MODELS.join("、"));
  const model = request.model;
  const isV95 = model === "mureka-music-v9.5";
  const other = readOther(request, model);
  const rawMode = other.musicMode === undefined ? "prompt" : other.musicMode;
  const modes = ["prompt", "lyrics", "instrumental"];
  if (typeof rawMode !== "string" || !modes.includes(rawMode)) {
    throw new Error("不支持的生成能力，可选：prompt（提示词生成歌曲）、lyrics（歌词生成歌曲）、instrumental（生成纯音乐）");
  }
  if (hasMedia(request)) throw new Error("Mureka 音乐生成仅支持文本输入，不支持参考图片、视频或音频");
  const mainText = (typeof request.text === "string" ? request.text : typeof request.prompt === "string" ? request.prompt : "").trim();
  const promptField = readString(other, "prompt");
  const legacyStylePrompt = readString(other, "stylePrompt");
  const lyricsField = readString(other, "lyrics");
  if (promptField.length > 2000) throw new Error("提示词不能超过 2000 个字符");
  if (lyricsField.length > 5000) throw new Error("歌词不能超过 5000 个字符");
  const n = other.n === undefined ? 1 : other.n;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 3) throw new Error("生成数量 n 需为 1~3 的整数");
  const duration = other.duration === undefined ? 0 : other.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || !Number.isInteger(duration) || duration < 0) {
    throw new Error("duration 需为非负整数（秒）");
  }
  if (!isV95 && duration !== 0) throw new Error("生成时长仅 mureka-music-v9.5 支持");
  const gender = readString(other, "gender");
  if (gender && !["female", "male"].includes(gender)) throw new Error("人声性别仅支持 female 或 male");
  const rawStyles = other.styles === undefined ? [] : other.styles;
  if (!Array.isArray(rawStyles)) throw new Error("styles 需为风格数组");
  const styles: string[] = [];
  for (const item of rawStyles) {
    if (typeof item !== "string" || !STYLES.includes(item)) throw new Error("不支持的风格，可选：" + STYLES.join("、"));
    if (!styles.includes(item)) styles.push(item);
  }

  if (rawMode === "lyrics") {
    const lyrics = lyricsField || mainText;
    const prompt = promptField || legacyStylePrompt;
    if (!lyrics) throw new Error("歌词生成歌曲需要填写歌词（lyrics）");
    if (lyrics.length > 5000) throw new Error("歌词不能超过 5000 个字符");
    if (prompt.length > 1024) throw new Error("风格提示词不能超过 1024 个字符");
    if (styles.length) throw new Error("风格列表 styles 仅提示词生成歌曲支持");
    const payload: Record<string, unknown> = { model, lyrics, n };
    if (prompt) payload.prompt = prompt;
    if (gender) payload.gender = gender;
    if (duration > 0) payload.duration = duration;
    return { endpoint: "generation", payload };
  }

  if (rawMode === "prompt") {
    const prompt = promptField || mainText;
    if (!prompt) throw new Error("提示词生成歌曲需要填写提示词（prompt）");
    if (prompt.length > 2000) throw new Error("提示词不能超过 2000 个字符");
    if (gender) throw new Error("人声性别仅歌词生成歌曲支持");
    if (lyricsField) throw new Error("歌词仅歌词生成歌曲支持");
    const payload: Record<string, unknown> = { model, prompt, n };
    if (styles.length) payload.styles = styles;
    if (duration > 0) payload.duration = duration;
    return { endpoint: "easy-generation", payload };
  }

  const prompt = promptField || mainText;
  if (!prompt) throw new Error("生成纯音乐需要填写提示词（prompt）");
  if (prompt.length > 1024) throw new Error("纯音乐提示词不能超过 1024 个字符");
  if (styles.length) throw new Error("风格列表 styles 仅提示词生成歌曲支持");
  if (gender) throw new Error("人声性别仅歌词生成歌曲支持");
  if (lyricsField) throw new Error("歌词仅歌词生成歌曲支持");
  const payload: Record<string, unknown> = { model, prompt };
  if (duration > 0) payload.duration = duration;
  return { endpoint: "instrumental-generation", payload };
}

export default {
  id: "tokenhubMurekaMusic",
  label: "腾讯云 TokenHub Mureka 音乐生成",
  version: "1.2.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · Mureka 音乐生成适配说明

- 统一接口前缀：https://tokenhub.tencentmaas.com/v1/wand/mureka-music/（同步调用，一次返回生成结果）
- 三种生成能力：
  - 歌词生成歌曲：POST /generation，面板填写歌词（必填，最多 5000 字符）+ 提示词（可选风格提示词，最多 1024 字符）、人声性别、生成数量（默认 1）、生成时长（仅 v9.5）。
  - 提示词生成歌曲：POST /easy-generation，面板填写提示词（必填，最多 2000 字符）、风格列表（13 种可多选）、生成数量（默认 1）、生成时长（仅 v9.5）。
  - 生成纯音乐：POST /instrumental-generation，面板填写提示词（必填，最多 1024 字符）、生成时长（仅 v9.5）。
- 仅支持文本创作，不支持图片、视频或音频参考。
- 结果音频链接为临时地址，平台会自动下载并保存到项目素材；默认在音乐尾部添加 5 秒水印。`,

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
    "id": "mureka-music-v9",
    "label": "Mureka-Music-v9",
    "type": "audio",
    "mode": [
      "text"
    ],
    "rules": [
      {
        "type": "select",
        "field": "musicMode",
        "title": "生成能力",
        "value": "prompt",
        "options": [
          {
            "label": "提示词生成歌曲",
            "value": "prompt"
          },
          {
            "label": "歌词生成歌曲",
            "value": "lyrics"
          },
          {
            "label": "生成纯音乐",
            "value": "instrumental"
          }
        ]
      },
      {
        "type": "input",
        "field": "prompt",
        "title": "提示词（提示词生成歌曲最多 2000 字符，其余最多 1024 字符）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 3,
          "maxlength": 2000,
          "placeholder": "描述歌曲主题、风格、情绪或画面感；歌词生成时作为可选风格提示词"
        }
      },
      {
        "type": "input",
        "field": "lyrics",
        "title": "歌词（歌词生成歌曲必填，最多 5000 字符）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 6,
          "maxlength": 5000,
          "placeholder": "支持 [Intro] / [Verse] / [Chorus] 等段落标签"
        }
      },
      {
        "type": "select",
        "field": "styles",
        "title": "风格列表（仅提示词生成歌曲可用，可多选）",
        "value": [],
        "props": {
          "multiple": true,
          "clearable": true
        },
        "options": [
          {
            "label": "流行 pop",
            "value": "pop"
          },
          {
            "label": "摇滚 rock",
            "value": "rock"
          },
          {
            "label": "爵士 jazz",
            "value": "jazz"
          },
          {
            "label": "节奏布鲁斯 r&b",
            "value": "r&b"
          },
          {
            "label": "电子舞曲 edm",
            "value": "edm"
          },
          {
            "label": "氛围 ambient",
            "value": "ambient"
          },
          {
            "label": "民谣 folk",
            "value": "folk"
          },
          {
            "label": "拉丁 latin",
            "value": "latin"
          },
          {
            "label": "韩流 k-pop",
            "value": "k-pop"
          },
          {
            "label": "日系 j-pop",
            "value": "j-pop"
          },
          {
            "label": "浩室 house",
            "value": "house"
          },
          {
            "label": "福音 gospel",
            "value": "gospel"
          },
          {
            "label": "低保真 lo-fi",
            "value": "lo-fi"
          }
        ]
      },
      {
        "type": "select",
        "field": "gender",
        "title": "人声性别（仅歌词生成歌曲可用）",
        "value": "",
        "options": [
          {
            "label": "自动（不指定）",
            "value": ""
          },
          {
            "label": "女声 female",
            "value": "female"
          },
          {
            "label": "男声 male",
            "value": "male"
          }
        ]
      },
      {
        "type": "inputNumber",
        "field": "n",
        "title": "生成数量（1~3 首）",
        "value": 1,
        "props": {
          "min": 1,
          "max": 3,
          "step": 1,
          "precision": 0
        }
      }
    ]
  },
  {
    "id": "mureka-music-v9.5",
    "label": "Mureka-Music-v9.5",
    "type": "audio",
    "mode": [
      "text"
    ],
    "rules": [
      {
        "type": "select",
        "field": "musicMode",
        "title": "生成能力",
        "value": "prompt",
        "options": [
          {
            "label": "提示词生成歌曲",
            "value": "prompt"
          },
          {
            "label": "歌词生成歌曲",
            "value": "lyrics"
          },
          {
            "label": "生成纯音乐",
            "value": "instrumental"
          }
        ]
      },
      {
        "type": "input",
        "field": "prompt",
        "title": "提示词（提示词生成歌曲最多 2000 字符，其余最多 1024 字符）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 3,
          "maxlength": 2000,
          "placeholder": "描述歌曲主题、风格、情绪或画面感；歌词生成时作为可选风格提示词"
        }
      },
      {
        "type": "input",
        "field": "lyrics",
        "title": "歌词（歌词生成歌曲必填，最多 5000 字符）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 6,
          "maxlength": 5000,
          "placeholder": "支持 [Intro] / [Verse] / [Chorus] 等段落标签"
        }
      },
      {
        "type": "select",
        "field": "styles",
        "title": "风格列表（仅提示词生成歌曲可用，可多选）",
        "value": [],
        "props": {
          "multiple": true,
          "clearable": true
        },
        "options": [
          {
            "label": "流行 pop",
            "value": "pop"
          },
          {
            "label": "摇滚 rock",
            "value": "rock"
          },
          {
            "label": "爵士 jazz",
            "value": "jazz"
          },
          {
            "label": "节奏布鲁斯 r&b",
            "value": "r&b"
          },
          {
            "label": "电子舞曲 edm",
            "value": "edm"
          },
          {
            "label": "氛围 ambient",
            "value": "ambient"
          },
          {
            "label": "民谣 folk",
            "value": "folk"
          },
          {
            "label": "拉丁 latin",
            "value": "latin"
          },
          {
            "label": "韩流 k-pop",
            "value": "k-pop"
          },
          {
            "label": "日系 j-pop",
            "value": "j-pop"
          },
          {
            "label": "浩室 house",
            "value": "house"
          },
          {
            "label": "福音 gospel",
            "value": "gospel"
          },
          {
            "label": "低保真 lo-fi",
            "value": "lo-fi"
          }
        ]
      },
      {
        "type": "select",
        "field": "gender",
        "title": "人声性别（仅歌词生成歌曲可用）",
        "value": "",
        "options": [
          {
            "label": "自动（不指定）",
            "value": ""
          },
          {
            "label": "女声 female",
            "value": "female"
          },
          {
            "label": "男声 male",
            "value": "male"
          }
        ]
      },
      {
        "type": "inputNumber",
        "field": "n",
        "title": "生成数量（1~3 首）",
        "value": 1,
        "props": {
          "min": 1,
          "max": 3,
          "step": 1,
          "precision": 0
        }
      },
      {
        "type": "inputNumber",
        "field": "duration",
        "title": "生成时长（秒，0 为自动，仅 v9.5 支持）",
        "value": 0,
        "props": {
          "min": 0,
          "max": 3600,
          "step": 1,
          "precision": 0
        }
      }
    ]
  }
],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    const apiKey = readApiKey(this);
    if (!request || typeof request !== "object") throw new Error("请求参数无效");
    const { endpoint, payload } = buildPayload(request);
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await this.tool.fetch(API_BASE + endpoint, {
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
    try { raw = await response.text(); } catch { if (this.signal?.aborted) throw new Error("音乐生成已取消"); raw = ""; }
    let parsed: unknown = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
    if (!response.ok) throw new Error(`音乐生成失败（HTTP ${response.status}）：${describeError(parsed, raw)}`);
    if (!parsed || typeof parsed !== "object") throw new Error("音乐生成返回内容无法解析");
    const body = parsed as Record<string, unknown>;
    const status = typeof body.status === "string" ? body.status : "";
    if (status === "failed" || body.failed_reason) {
      throw Object.assign(new Error("音乐生成失败：" + describeError(body, raw)), { code: "MEDIA_TASK_FAILED" });
    }
    if (status !== "succeeded") {
      throw new Error(`音乐生成任务未完成（状态：${status || "未知"}），请稍后重新生成`);
    }
    const choices = Array.isArray(body.choices) ? body.choices : [];
    const assets: MediaAsset[] = [];
    for (const item of choices) {
      if (!item || typeof item !== "object") continue;
      const url = (item as Record<string, unknown>).url;
      if (typeof url === "string" && /^https?:\/\//i.test(url.trim())) {
        assets.push({ mediaType: "audio", type: "url", url: url.trim(), mimeType: "audio/mpeg" });
      }
    }
    if (!assets.length) throw new Error("接口未返回生成音频：" + describeError(body, raw));
    this.signal?.throwIfAborted();
    return assets;
  },
};
