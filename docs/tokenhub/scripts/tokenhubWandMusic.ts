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

type ProviderTaskData = { [key: string]: unknown };

type Context = {
  config: { apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: ProviderTaskData) => Promise<void>;
  tool: { fetch: typeof globalThis.fetch };
};

const TASK_KIND = "tokenhubWandMusic";
const MODEL_ID = "wand-vega-music-1.0";
const API_BASE = "https://tokenhub.tencentmaas.com/v1/wand/vega-music";
const ENDPOINTS: Record<string, string> = {
  lyrics_to_song: "lyrics_to_song",
  prompt_to_song: "prompt_to_song",
  instrumental: "instrumental",
  sound_effect: "sound_effect",
  video_to_music: "video_to_music",
  remake: "remake",
  timed_music: "timed_music",
};
const ALLOWED_OTHER = ["musicMode", "prompt", "lyrics", "gender", "duration", "instrumental", "remakeType", "vocalReference", "melodyReference", "stylePrompt"];
const REMAKE_TYPES = ["cover", "remix", "adapt", "edit"];
const SUBMIT_TIMEOUT_MS = 60000;
const QUERY_TIMEOUT_MS = 30000;
const WAIT_TIMEOUT_MS = 900000;
const POLL_INTERVAL_MS = 5000;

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
    const fields = [obj.error, (obj.data as Record<string, unknown> | undefined)?.error, (obj.task as Record<string, unknown> | undefined)?.error];
    for (const field of fields) {
      if (typeof field === "string" && field.trim()) return field.trim();
      if (field && typeof field === "object") {
        const e = field as Record<string, unknown>;
        const message = typeof e.message === "string" ? e.message.trim() : "";
        const code = e.code !== undefined && e.code !== null ? String(e.code) : "";
        const type = typeof e.type === "string" && e.type.trim() ? e.type.trim() : "";
        const parts = [code, message || type].filter(Boolean);
        if (parts.length) return parts.join(" ");
      }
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

function checkNoCommonTts(request: AudioRequest): void {
  for (const key of ["voice", "speed", "volume", "pitch", "language", "format", "sampleRate"] as const) {
    if ((request as Record<string, unknown>)[key] !== undefined) throw new Error("WAND 音乐生成不支持语音合成参数：" + key);
  }
}

function assertNoMedia(request: AudioRequest, mode: string): void {
  if ((request.images?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0) {
    throw new Error(mode + " 不支持直接传入图片、视频或音频参考素材");
  }
}

function buildPayload(request: AudioRequest): { endpoint: string; payload: Record<string, unknown> } {
  checkNoCommonTts(request);
  if (!request || request.model !== MODEL_ID) throw new Error("不支持的模型，仅支持 " + MODEL_ID);
  const other = readOther(request);
  const rawMode = other.musicMode === undefined ? "prompt_to_song" : other.musicMode;
  if (typeof rawMode !== "string" || !Object.prototype.hasOwnProperty.call(ENDPOINTS, rawMode)) {
    throw new Error("不支持的音乐能力，可选：" + Object.keys(ENDPOINTS).join("、"));
  }
  const mainText = (typeof request.text === "string" ? request.text : typeof request.prompt === "string" ? request.prompt : "").trim();
  const promptField = readString(other, "prompt");
  const legacyStylePrompt = readString(other, "stylePrompt");
  const lyricsField = readString(other, "lyrics");
  if (promptField.length > 2000) throw new Error("提示词不能超过 2000 个字符");
  if (lyricsField.length > 5000) throw new Error("歌词不能超过 5000 个字符");
  const gender = readString(other, "gender");
  if (gender && !["male", "female"].includes(gender)) throw new Error("人声性别仅支持 male 或 female");
  const duration = other.duration === undefined ? 0 : other.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || !Number.isInteger(duration) || duration < 0) {
    throw new Error("duration 需为非负整数（秒）");
  }
  const instrumental = other.instrumental === undefined ? false : other.instrumental;
  if (typeof instrumental !== "boolean") throw new Error("instrumental 必须为布尔值");
  const remakeType = readString(other, "remakeType");
  if (remakeType && !REMAKE_TYPES.includes(remakeType)) throw new Error("翻唱/混音/改编类型仅支持 cover、remix、adapt、edit");
  const vocalReference = readUrlField(other, "vocalReference", "参考音色链接");
  const melodyReference = readUrlField(other, "melodyReference", "参考旋律链接");

  if (rawMode !== "lyrics_to_song" && gender) throw new Error("人声性别仅歌词生曲支持");
  if (rawMode !== "remake") {
    if (remakeType) throw new Error("翻唱/混音/改编类型仅 remake 可用");
    if (rawMode !== "lyrics_to_song" && lyricsField) throw new Error("歌词参数仅歌词生曲或 remake 可用");
    if (vocalReference || melodyReference) throw new Error("参考音色/旋律链接仅 remake 的 edit 类型可用");
  } else {
    if (remakeType && remakeType !== "edit" && (vocalReference || melodyReference)) {
      throw new Error("参考音色/旋律链接仅 remake 的 edit 类型可用");
    }
    if (lyricsField && (!remakeType || (remakeType !== "remix" && remakeType !== "adapt"))) {
      throw new Error("改词歌词仅 remake 的 remix / adapt 类型可用，请先选择对应类型");
    }
  }
  if (rawMode !== "timed_music" && instrumental) throw new Error("instrumental 仅定长配乐 timed_music 可用");
  if (rawMode === "sound_effect") {
    if (duration > 0 && (duration < 1 || duration > 30)) throw new Error("音效时长需为 1~30 的整数秒");
  } else if (rawMode === "timed_music") {
    if (duration > 0 && (duration < 3 || duration > 600)) throw new Error("定长配乐时长需为 3~600 的整数秒");
  } else if (duration > 0) {
    throw new Error("当前音乐能力不支持 duration 参数");
  }

  if (rawMode === "lyrics_to_song") {
    const lyrics = lyricsField || mainText;
    const prompt = promptField || legacyStylePrompt;
    if (!lyrics) throw new Error("歌词生曲需要填写歌词（lyrics）");
    if (prompt.length > 2000) throw new Error("风格描述不能超过 2000 个字符");
    if ((request.images?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0) throw new Error("歌词生曲仅支持最多 1 段参考音频，不支持图片或视频");
    if ((request.audios?.length ?? 0) > 1) throw new Error("歌词生曲最多支持 1 段参考音频");
    const payload: Record<string, unknown> = { model: MODEL_ID, lyrics };
    if (prompt) payload.prompt = prompt;
    if (gender) payload.gender = gender;
    if (request.audios?.length) payload.reference_audios = [{ url: mediaToUrl(request.audios[0]!, "参考音频") }];
    return { endpoint: ENDPOINTS[rawMode]!, payload };
  }

  if (rawMode === "prompt_to_song" || rawMode === "instrumental" || rawMode === "sound_effect") {
    assertNoMedia(request, rawMode);
    const prompt = promptField || mainText;
    if (!prompt) throw new Error((rawMode === "prompt_to_song" ? "提示词生曲" : rawMode === "instrumental" ? "纯音乐" : "音效") + "需要填写提示词（prompt）");
    if (prompt.length > 2000) throw new Error("音乐描述不能超过 2000 个字符");
    const payload: Record<string, unknown> = { model: MODEL_ID, prompt };
    if (rawMode === "sound_effect" && duration > 0) payload.duration = duration;
    return { endpoint: ENDPOINTS[rawMode]!, payload };
  }

  if (rawMode === "video_to_music") {
    if ((request.images?.length ?? 0) > 0 || (request.audios?.length ?? 0) > 0) throw new Error("视频配乐仅支持视频参考，不支持图片或音频");
    const videos = request.videos ?? [];
    if (videos.length < 1 || videos.length > 10) throw new Error("视频配乐需要 1~10 段视频参考（请在画布连接视频节点）");
    const prompt = promptField || mainText;
    if (prompt.length > 2000) throw new Error("风格引导不能超过 2000 个字符");
    const payload: Record<string, unknown> = {
      model: MODEL_ID,
      videos: videos.map((item, index) => ({ url: mediaToUrl(item, `参考视频${index + 1}`) })),
    };
    if (prompt) payload.prompt = prompt;
    return { endpoint: ENDPOINTS[rawMode]!, payload };
  }

  if (rawMode === "remake") {
    if ((request.images?.length ?? 0) > 0 || (request.videos?.length ?? 0) > 0) throw new Error("翻唱/混音/改编仅支持音频参考，不支持图片或视频");
    const audios = request.audios ?? [];
    if (audios.length !== 1) throw new Error("翻唱/混音/改编需要且仅需要 1 段源音频（请在画布连接音频节点）");
    const prompt = promptField || mainText;
    if (!prompt) throw new Error("翻唱/混音/改编需要填写提示词（prompt）");
    if (prompt.length > 2000) throw new Error("目标风格/演唱要求不能超过 2000 个字符");
    const audioItems: Record<string, unknown>[] = [{ url: mediaToUrl(audios[0]!, "源音频") }];
    if (vocalReference) audioItems.push({ vocal_url: vocalReference });
    if (melodyReference) audioItems.push({ melody_url: melodyReference });
    const payload: Record<string, unknown> = { model: MODEL_ID, audios: audioItems, prompt };
    if (remakeType) payload.type = remakeType;
    if (lyricsField) payload.lyrics = lyricsField;
    return { endpoint: ENDPOINTS[rawMode]!, payload };
  }

  // timed_music
  assertNoMedia(request, rawMode);
  const timedPrompt = promptField || mainText;
  if (timedPrompt.length > 2000) throw new Error("音乐描述不能超过 2000 个字符");
  const payload: Record<string, unknown> = { model: MODEL_ID };
  if (timedPrompt) payload.prompt = timedPrompt;
  if (duration > 0) payload.duration = duration;
  if (instrumental) payload.instrumental = true;
  return { endpoint: ENDPOINTS[rawMode]!, payload };
}

async function fetchWithTimeout(ctx: Context, url: string, init: { method: string; headers: Record<string, string>; body?: string }, timeoutMs: number): Promise<{ ok: boolean; status: number; text: string }> {
  ensureNotAborted(ctx.signal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onAbort = () => controller.abort();
  ctx.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await ctx.tool.fetch(url, { ...init, signal: controller.signal });
    return { ok: response.ok, status: response.status, text: await response.text() };
  } catch (error) {
    if (ctx.signal?.aborted) throw abortError(ctx.signal);
    if (timedOut) throw new Error("请求超时，请稍后重试");
    throw new Error("请求失败：" + (error instanceof Error ? error.message : String(error)));
  } finally {
    clearTimeout(timer);
    ctx.signal?.removeEventListener("abort", onAbort);
  }
}

function extractTaskId(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const obj = value as Record<string, unknown>;
  const data = obj.data && typeof obj.data === "object" ? obj.data as Record<string, unknown> : undefined;
  const task = obj.task && typeof obj.task === "object" ? obj.task as Record<string, unknown> : undefined;
  for (const candidate of [obj.id, obj.task_id, data?.id, data?.task_id, task?.id, task?.task_id]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return "";
}

function parseTask(record: Record<string, unknown>): { status: string; body: Record<string, unknown> } {
  const data = record.data && typeof record.data === "object" ? record.data as Record<string, unknown> : record;
  const task = record.task && typeof record.task === "object" ? record.task as Record<string, unknown> : data;
  const status = typeof task.status === "string" ? task.status : typeof data.status === "string" ? data.status : typeof record.status === "string" ? record.status : "";
  return { status: status.toLowerCase(), body: task };
}

async function waitForAudio(ctx: Context, apiKey: string, taskId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let transientMessage = "";
  while (true) {
    ensureNotAborted(ctx.signal);
    let response: { ok: boolean; status: number; text: string } | undefined;
    try {
      response = await fetchWithTimeout(ctx, `${API_BASE}/tasks/${encodeURIComponent(taskId)}`, {
        method: "GET",
        headers: { Authorization: "Bearer " + apiKey },
      }, QUERY_TIMEOUT_MS);
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      transientMessage = error instanceof Error ? error.message : String(error);
    }
    if (response) {
      let parsed: unknown = null;
      try { parsed = response.text ? JSON.parse(response.text) : null; } catch { parsed = null; }
      if (!response.ok) {
        const message = describeError(parsed, response.text);
        if (response.status === 429 || response.status >= 500) {
          transientMessage = `HTTP ${response.status}：${message}`;
        } else {
          throw new Error(`查询音乐任务失败（HTTP ${response.status}）：${message}`);
        }
      } else if (!parsed || typeof parsed !== "object") {
        transientMessage = "返回内容无法解析";
      } else {
        const record = parsed as Record<string, unknown>;
        const { status, body } = parseTask(record);
        if (status === "succeeded" || status === "success") {
          const output = body.output && typeof body.output === "object" ? body.output as Record<string, unknown> : record.output && typeof record.output === "object" ? record.output as Record<string, unknown> : undefined;
          const audios = Array.isArray(output?.audios) ? output!.audios : Array.isArray(body.audios) ? body.audios : [];
          const assets: MediaAsset[] = [];
          for (const item of audios) {
            if (!item || typeof item !== "object") continue;
            const url = (item as Record<string, unknown>).url;
            if (typeof url === "string" && /^https?:\/\//i.test(url.trim())) {
              assets.push({ mediaType: "audio", type: "url", url: url.trim(), mimeType: "audio/mpeg" });
            }
          }
          if (!assets.length) throw new Error("音乐任务已完成但未返回音频链接");
          return assets;
        }
        if (status === "failed" || status === "timeouted" || status === "timed_out" || status === "cancelled" || status === "canceled") {
          const message = describeError(body, response.text) || describeError(record, response.text);
          throw Object.assign(new Error("音乐生成失败：" + message), { code: "MEDIA_TASK_FAILED" });
        }
        if (!status && record.error) {
          throw Object.assign(new Error("音乐生成失败：" + describeError(record, response.text)), { code: "MEDIA_TASK_FAILED" });
        }
        transientMessage = "";
      }
    }
    if (Date.now() >= deadline) {
      throw new Error(`等待音乐生成超时，任务可能仍在处理中（任务编号：${taskId}${transientMessage ? "；最近一次查询：" + transientMessage : ""}）`);
    }
    await sleep(POLL_INTERVAL_MS, ctx.signal);
  }
}

export default {
  id: "tokenhubWandMusic",
  label: "腾讯云 TokenHub WAND 音乐生成",
  version: "1.1.0",
  apiUrl: "https://tokenhub.tencentmaas.com",
  readme: `腾讯云 TokenHub · WAND 音乐生成适配说明

- 统一接口前缀：https://tokenhub.tencentmaas.com/v1/wand/vega-music/，模型固定 wand-vega-music-1.0，异步提交后轮询查询任务。
- 7 种能力通过“音乐能力”切换：提示词生曲、歌词生曲、纯音乐、音效、视频配乐、翻唱/混音/改编、定长配乐。
- 提示词和歌词统一在参数面板填写：歌词生曲填写歌词（必填）+ 提示词（可选）；提示词生曲/纯音乐/音效填写提示词（必填）；视频配乐和定长配乐提示词可选；翻唱/混音/改编填写提示词（必填），remix/adapt 可填改词歌词，edit 可填参考音色/旋律。
- 音效 duration 取 1~30 秒，定长配乐 duration 取 3~600 秒，不填由模型决定。
- 结果链接为临时地址，平台会自动下载并保存到项目素材；每次固定产出 1 首 mp3。`,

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
    "id": "wand-vega-music-1.0",
    "label": "WAND-Vega-Music-1.0",
    "type": "audio",
    "mode": [
      "text",
      [
        "audioReference:1"
      ],
      [
        "videoReference:10"
      ]
    ],
    "rules": [
      {
        "type": "select",
        "field": "musicMode",
        "title": "音乐能力（对应 7 个端点）",
        "value": "prompt_to_song",
        "options": [
          {
            "label": "提示词生曲 prompt_to_song",
            "value": "prompt_to_song"
          },
          {
            "label": "歌词生曲 lyrics_to_song",
            "value": "lyrics_to_song"
          },
          {
            "label": "纯音乐 instrumental",
            "value": "instrumental"
          },
          {
            "label": "音效 sound_effect",
            "value": "sound_effect"
          },
          {
            "label": "视频配乐 video_to_music",
            "value": "video_to_music"
          },
          {
            "label": "翻唱 / 混音 / 改编 remake",
            "value": "remake"
          },
          {
            "label": "定长配乐 timed_music",
            "value": "timed_music"
          }
        ]
      },
      {
        "type": "select",
        "field": "remakeType",
        "title": "翻唱 / 混音 / 改编类型（仅 remake 可用）",
        "value": "",
        "options": [
          {
            "label": "自动（不指定）",
            "value": ""
          },
          {
            "label": "翻唱 cover",
            "value": "cover"
          },
          {
            "label": "混音 remix",
            "value": "remix"
          },
          {
            "label": "改编 adapt",
            "value": "adapt"
          },
          {
            "label": "参考音色/旋律编辑 edit",
            "value": "edit"
          }
        ]
      },
      {
        "type": "input",
        "field": "prompt",
        "title": "提示词（最多 2000 字符）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 3,
          "maxlength": 2000,
          "placeholder": "描述音乐主题、风格、情绪或画面感"
        }
      },
      {
        "type": "input",
        "field": "lyrics",
        "title": "歌词（歌词生曲必填；翻唱/混音/改编的 remix / adapt 可选）",
        "value": "",
        "props": {
          "type": "textarea",
          "rows": 6,
          "maxlength": 5000,
          "placeholder": "歌词原文，可含 [Verse] / [Chorus] 等段落标记"
        }
      },
      {
        "type": "select",
        "field": "gender",
        "title": "人声性别（仅歌词生曲可用）",
        "value": "",
        "options": [
          {
            "label": "自动（不指定）",
            "value": ""
          },
          {
            "label": "男声 male",
            "value": "male"
          },
          {
            "label": "女声 female",
            "value": "female"
          }
        ]
      },
      {
        "type": "inputNumber",
        "field": "duration",
        "title": "时长（秒，0 为自动；音效 1~30，定长配乐 3~600）",
        "value": 0,
        "props": {
          "min": 0,
          "max": 600,
          "step": 1,
          "precision": 0
        }
      },
      {
        "type": "switch",
        "field": "instrumental",
        "title": "定长配乐强制无人声（仅定长配乐可用）",
        "value": false
      },
      {
        "type": "input",
        "field": "vocalReference",
        "title": "参考音色链接（仅 remake 的 edit 类型可用，可选）",
        "value": "",
        "props": {
          "placeholder": "填写公网音频链接"
        }
      },
      {
        "type": "input",
        "field": "melodyReference",
        "title": "参考旋律链接（仅 remake 的 edit 类型可用，可选）",
        "value": "",
        "props": {
          "placeholder": "填写公网音频链接"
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
    const response = await fetchWithTimeout(this, `${API_BASE}/${endpoint}`, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }, SUBMIT_TIMEOUT_MS);
    let parsed: unknown = null;
    try { parsed = response.text ? JSON.parse(response.text) : null; } catch { parsed = null; }
    if (!response.ok) throw new Error(`提交音乐任务失败（HTTP ${response.status}）：${describeError(parsed, response.text)}`);
    const taskId = extractTaskId(parsed);
    if (!taskId) throw new Error("接口未返回任务编号：" + describeError(parsed, response.text));
    const mode = typeof payload.model === "string" && typeof request.other?.musicMode === "string" ? request.other.musicMode : "prompt_to_song";
    await this.saveTaskData?.({ kind: TASK_KIND, model: MODEL_ID, mode, taskId });
    return await waitForAudio(this, apiKey, taskId);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    ensureNotAborted(this.signal);
    if (!data || typeof data !== "object") throw new Error("恢复数据无效");
    if (data.kind !== TASK_KIND || data.model !== MODEL_ID) throw new Error("恢复数据无效");
    const taskId = typeof data.taskId === "string" ? data.taskId.trim() : "";
    if (!taskId) throw new Error("恢复数据无效");
    const apiKey = readApiKey(this);
    return await waitForAudio(this, apiKey, taskId);
  },
};
