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

const ENDPOINT = "https://tokenhub.tencentmaas.com/v1/wand/asrproxy/sync_transcribe";
const MODEL = "wand-asr-v1";
const REQUEST_TIMEOUT = 300000;
const MAX_RAW_SIZE = 75 * 1024 * 1024;
const MAX_BASE64_LENGTH = 100 * 1024 * 1024;
const ALLOWED_OTHER = new Set(["lang"]);
const LANGUAGES = new Set(["af-ZA", "sq-AL", "am-ET", "ar-DZ", "ar-BH", "ar-EG", "ar-IQ", "ar-IL", "ar-JO", "ar-KW", "ar-LB", "ar-MR", "ar-MA", "ar-OM", "ar-QA", "ar-SA", "ar-PS", "ar-SY", "ar-TN", "ar-AE", "ar-YE", "hy-AM", "az-AZ", "eu-ES", "bn-BD", "bn-IN", "bs-BA", "bg-BG", "my-MM", "ca-ES", "zh-CN", "zh-HK", "zh-TW", "yue", "hr-HR", "cs-CZ", "da-DK", "nl-BE", "nl-NL", "en-AU", "en-CA", "en-GH", "en-HK", "en-IN", "en-IE", "en-KE", "en-NZ", "en-NG", "en-PK", "en-PH", "en-SG", "en-ZA", "en-TZ", "en-GB", "en-US", "et-EE", "fil-PH", "fi-FI", "fr-BE", "fr-CA", "fr-FR", "fr-CH", "gl-ES", "ka-GE", "de-AT", "de-DE", "de-CH", "el-GR", "gu-IN", "iw-IL", "hi-IN", "hu-HU", "is-IS", "id-ID", "it-IT", "it-CH", "ja-JP", "jv-ID", "kn-IN", "kk-KZ", "km-KH", "rw-RW", "ko-KR", "lo-LA", "lv-LV", "lt-LT", "mk-MK", "ms-MY", "ml-IN", "mr-IN", "mn-MN", "ne-NP", "no-NO", "fa-IR", "pl-PL", "pt-BR", "pt-PT", "pa-Guru-IN", "ro-RO", "ru-RU", "sr-RS", "si-LK", "sk-SK", "sl-SI", "st-ZA", "es-AR", "es-BO", "es-CL", "es-CO", "es-CR", "es-DO", "es-EC", "es-SV", "es-GT", "es-HN", "es-MX", "es-NI", "es-PA", "es-PY", "es-PE", "es-PR", "es-ES", "es-US", "es-UY", "es-VE", "su-ID", "sw-KE", "sw-TZ", "ss-Latn-ZA", "sv-SE", "ta-IN", "ta-MY", "ta-SG", "ta-LK", "te-IN", "th-TH", "ts-ZA", "tn-Latn-ZA", "tr-TR", "uk-UA", "ur-IN", "ur-PK", "uz-UZ", "ve-ZA", "vi-VN", "xh-ZA", "zu-ZA"]);

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}

function audioFormat(mimeType: string): string | null {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  if (mime === "audio/wav" || mime === "audio/x-wav" || mime === "audio/wave") return "wav";
  if (mime === "audio/mpeg" || mime === "audio/mp3") return "mp3";
  if (mime === "audio/ogg" || mime === "audio/opus") return "ogg";
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a") return "m4a";
  if (mime === "audio/aac") return "aac";
  if (mime === "audio/amr") return "amr";
  if (mime === "audio/flac") return "flac";
  if (mime === "audio/pcm" || mime === "audio/l16") return "pcm";
  if (mime === "audio/webm") return "webm";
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
  id: "tokenhubWandAsr",
  label: "腾讯云 TokenHub WAND ASR V1",
  version: "1.0.0",
  readme: "接入腾讯云大模型服务平台 TokenHub 的 WAND ASR V1 接口（wand-asr-v1）。\n使用方式：在音频节点的工具中选择 WAND ASR V1，自动提交当前音频并返回识别文本，生成新的文本节点。\n支持常见音视频格式，音频/视频最长 30 分钟；Base64 提交时文件大小不能超过 75 MB，转为 Base64 后不能超过 100 MB。\n可选识别语种 lang（对应接口 source，缺省自动检测），支持中文普通话、粤语、英语等 147 个地区/语言代码。\n接口为同步调用，识别结果直接返回全文文本。",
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
      id: "wand-asr-v1",
      label: "WAND ASR V1",
      type: "tool",
      rules: [
        {
          type: "select",
          field: "lang",
          title: "识别语种",
          value: "",
          options: [
              { label: "自动检测（缺省）", value: "" },
              { label: "南非荷兰语（南非）", value: "af-ZA" },
              { label: "阿尔巴尼亚语（阿尔巴尼亚）", value: "sq-AL" },
              { label: "阿姆哈拉语（埃塞俄比亚）", value: "am-ET" },
              { label: "阿拉伯语（阿尔及利亚）", value: "ar-DZ" },
              { label: "阿拉伯语（巴林）", value: "ar-BH" },
              { label: "阿拉伯语（埃及）", value: "ar-EG" },
              { label: "阿拉伯语（伊拉克）", value: "ar-IQ" },
              { label: "阿拉伯语（以色列）", value: "ar-IL" },
              { label: "阿拉伯语（约旦）", value: "ar-JO" },
              { label: "阿拉伯语（科威特）", value: "ar-KW" },
              { label: "阿拉伯语（黎巴嫩）", value: "ar-LB" },
              { label: "阿拉伯语（毛里塔尼亚）", value: "ar-MR" },
              { label: "阿拉伯语（摩洛哥）", value: "ar-MA" },
              { label: "阿拉伯语（阿曼）", value: "ar-OM" },
              { label: "阿拉伯语（卡塔尔）", value: "ar-QA" },
              { label: "阿拉伯语（沙特阿拉伯）", value: "ar-SA" },
              { label: "阿拉伯语（巴勒斯坦国）", value: "ar-PS" },
              { label: "阿拉伯语（叙利亚）", value: "ar-SY" },
              { label: "阿拉伯语（突尼斯）", value: "ar-TN" },
              { label: "阿拉伯语（阿拉伯联合酋长国）", value: "ar-AE" },
              { label: "阿拉伯语（也门）", value: "ar-YE" },
              { label: "亚美尼亚语（亚美尼亚）", value: "hy-AM" },
              { label: "阿塞拜疆语（阿塞拜疆）", value: "az-AZ" },
              { label: "巴斯克语（西班牙）", value: "eu-ES" },
              { label: "孟加拉语（孟加拉）", value: "bn-BD" },
              { label: "孟加拉语（印度）", value: "bn-IN" },
              { label: "波斯尼亚语（波斯尼亚和黑塞哥维那）", value: "bs-BA" },
              { label: "保加利亚语（保加利亚）", value: "bg-BG" },
              { label: "缅甸语（缅甸）", value: "my-MM" },
              { label: "加泰罗尼亚语（西班牙）", value: "ca-ES" },
              { label: "简体中文（中国）", value: "zh-CN" },
              { label: "中文（中国香港简体）", value: "zh-HK" },
              { label: "中文（中国台湾繁体）", value: "zh-TW" },
              { label: "中文粤语（中国香港繁体）", value: "yue" },
              { label: "克罗地亚语（克罗地亚）", value: "hr-HR" },
              { label: "捷克语（捷克共和国）", value: "cs-CZ" },
              { label: "丹麦语（丹麦）", value: "da-DK" },
              { label: "荷兰语（比利时）", value: "nl-BE" },
              { label: "荷兰语（荷兰）", value: "nl-NL" },
              { label: "英语（澳大利亚）", value: "en-AU" },
              { label: "英语（加拿大）", value: "en-CA" },
              { label: "英语（加纳）", value: "en-GH" },
              { label: "英语（中国香港）", value: "en-HK" },
              { label: "英语（印度）", value: "en-IN" },
              { label: "英语（爱尔兰）", value: "en-IE" },
              { label: "英语（肯尼亚）", value: "en-KE" },
              { label: "英语（新西兰）", value: "en-NZ" },
              { label: "英语（尼日利亚）", value: "en-NG" },
              { label: "英语（巴基斯坦）", value: "en-PK" },
              { label: "英语（菲律宾）", value: "en-PH" },
              { label: "英语（新加坡）", value: "en-SG" },
              { label: "英语（南非）", value: "en-ZA" },
              { label: "英语（坦桑尼亚）", value: "en-TZ" },
              { label: "英语（英国）", value: "en-GB" },
              { label: "英语（美国）", value: "en-US" },
              { label: "爱沙尼亚语（爱沙尼亚）", value: "et-EE" },
              { label: "菲律宾语（菲律宾）", value: "fil-PH" },
              { label: "芬兰语（芬兰）", value: "fi-FI" },
              { label: "法语（比利时）", value: "fr-BE" },
              { label: "法语（加拿大）", value: "fr-CA" },
              { label: "法语（法国）", value: "fr-FR" },
              { label: "法语（瑞士）", value: "fr-CH" },
              { label: "加利西亚语（西班牙）", value: "gl-ES" },
              { label: "格鲁吉亚语（格鲁吉亚）", value: "ka-GE" },
              { label: "德语（奥地利）", value: "de-AT" },
              { label: "德语（德国）", value: "de-DE" },
              { label: "德语（瑞士）", value: "de-CH" },
              { label: "希腊语（希腊）", value: "el-GR" },
              { label: "古吉拉特语（印度）", value: "gu-IN" },
              { label: "希伯来语（以色列）", value: "iw-IL" },
              { label: "印地语（印度）", value: "hi-IN" },
              { label: "匈牙利语（匈牙利）", value: "hu-HU" },
              { label: "冰岛语（冰岛）", value: "is-IS" },
              { label: "印度尼西亚语（印度尼西亚）", value: "id-ID" },
              { label: "意大利语（意大利）", value: "it-IT" },
              { label: "意大利语（瑞士）", value: "it-CH" },
              { label: "日语（日本）", value: "ja-JP" },
              { label: "爪哇语（印度尼西亚）", value: "jv-ID" },
              { label: "卡纳达语（印度）", value: "kn-IN" },
              { label: "哈萨克语（哈萨克斯坦）", value: "kk-KZ" },
              { label: "高棉语（柬埔寨）", value: "km-KH" },
              { label: "卢旺达语（卢旺达）", value: "rw-RW" },
              { label: "韩语（韩国）", value: "ko-KR" },
              { label: "老挝语（老挝）", value: "lo-LA" },
              { label: "拉脱维亚语（拉脱维亚）", value: "lv-LV" },
              { label: "立陶宛语（立陶宛）", value: "lt-LT" },
              { label: "马其顿语（北马其顿）", value: "mk-MK" },
              { label: "马来语（马来西亚）", value: "ms-MY" },
              { label: "马拉雅拉姆语（印度）", value: "ml-IN" },
              { label: "马拉地语（印度）", value: "mr-IN" },
              { label: "蒙古语（蒙古）", value: "mn-MN" },
              { label: "尼泊尔语（尼泊尔）", value: "ne-NP" },
              { label: "博克马尔挪威语（挪威）", value: "no-NO" },
              { label: "波斯语（伊朗）", value: "fa-IR" },
              { label: "波兰语（波兰）", value: "pl-PL" },
              { label: "葡萄牙语（巴西）", value: "pt-BR" },
              { label: "葡萄牙语（葡萄牙）", value: "pt-PT" },
              { label: "旁遮普语（果鲁穆奇语，印度）", value: "pa-Guru-IN" },
              { label: "罗马尼亚语（罗马尼亚）", value: "ro-RO" },
              { label: "俄语（俄罗斯）", value: "ru-RU" },
              { label: "塞尔维亚语（塞尔维亚）", value: "sr-RS" },
              { label: "僧伽罗语（斯里兰卡）", value: "si-LK" },
              { label: "斯洛伐克语（斯洛伐克）", value: "sk-SK" },
              { label: "斯洛文尼亚语（斯洛文尼亚）", value: "sl-SI" },
              { label: "南索托语（南非）", value: "st-ZA" },
              { label: "西班牙语（阿根廷）", value: "es-AR" },
              { label: "西班牙语（玻利维亚）", value: "es-BO" },
              { label: "西班牙语（智利）", value: "es-CL" },
              { label: "西班牙语（哥伦比亚）", value: "es-CO" },
              { label: "西班牙语（哥斯达黎加）", value: "es-CR" },
              { label: "西班牙语（多米尼加共和国）", value: "es-DO" },
              { label: "西班牙语（厄瓜多尔）", value: "es-EC" },
              { label: "西班牙语（萨尔瓦多）", value: "es-SV" },
              { label: "西班牙语（危地马拉）", value: "es-GT" },
              { label: "西班牙语（洪都拉斯）", value: "es-HN" },
              { label: "西班牙语（墨西哥）", value: "es-MX" },
              { label: "西班牙语（尼加拉瓜）", value: "es-NI" },
              { label: "西班牙语（巴拿马）", value: "es-PA" },
              { label: "西班牙语（巴拉圭）", value: "es-PY" },
              { label: "西班牙语（秘鲁）", value: "es-PE" },
              { label: "西班牙语（波多黎各）", value: "es-PR" },
              { label: "西班牙语（西班牙）", value: "es-ES" },
              { label: "西班牙语（美国）", value: "es-US" },
              { label: "西班牙语（乌拉圭）", value: "es-UY" },
              { label: "西班牙语（委内瑞拉）", value: "es-VE" },
              { label: "巽他语（印度尼西亚）", value: "su-ID" },
              { label: "斯瓦希里语（肯尼亚）", value: "sw-KE" },
              { label: "斯瓦希里语（坦桑尼亚）", value: "sw-TZ" },
              { label: "斯威士语（拉丁字母，南非）", value: "ss-Latn-ZA" },
              { label: "瑞典语（瑞典）", value: "sv-SE" },
              { label: "泰米尔语（印度）", value: "ta-IN" },
              { label: "泰米尔语（马来西亚）", value: "ta-MY" },
              { label: "泰米尔语（新加坡）", value: "ta-SG" },
              { label: "泰米尔语（斯里兰卡）", value: "ta-LK" },
              { label: "泰卢固语（印度）", value: "te-IN" },
              { label: "泰语（泰国）", value: "th-TH" },
              { label: "聪加语（南非）", value: "ts-ZA" },
              { label: "茨瓦纳语（拉丁字母，南非）", value: "tn-Latn-ZA" },
              { label: "土耳其语（土耳其）", value: "tr-TR" },
              { label: "乌克兰语（乌克兰）", value: "uk-UA" },
              { label: "乌尔都语（印度）", value: "ur-IN" },
              { label: "乌尔都语（巴基斯坦）", value: "ur-PK" },
              { label: "乌兹别克语（乌兹别克斯坦）", value: "uz-UZ" },
              { label: "文达语（南非）", value: "ve-ZA" },
              { label: "越南语（越南）", value: "vi-VN" },
              { label: "科萨语（南非）", value: "xh-ZA" },
              { label: "祖鲁语（南非）", value: "zu-ZA" }
          ],
          props: { placeholder: "留空则自动检测语种" },
        },
      ],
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
    const other = request.other ?? {};
    for (const key of Object.keys(other)) {
      if (!ALLOWED_OTHER.has(key)) throw new Error("不支持的参数：" + key);
    }
    const selectedSource = typeof other.lang === "string" ? other.lang.trim() : "";
    if (selectedSource && !LANGUAGES.has(selectedSource)) throw new Error("识别语种参数无效：" + selectedSource);

    const body: Record<string, unknown> = { model: MODEL };
    const format = audioFormat(audio.mimeType ?? "");
    if (format) body.voice_encode_format = format;
    if (selectedSource) body.source = selectedSource;
    if (audio.type === "url") {
      if (!isHttpUrl(audio.url)) throw new Error("音频地址必须是公网可访问的 HTTP(S) 地址");
      body.input_url = audio.url;
    } else {
      let data: string;
      if (audio.type === "base64") {
        data = audio.data.trim();
        const prefix = /^data:(?:audio|video)\/[a-z0-9.+-]+;base64,/i.exec(data);
        if (prefix) data = data.slice(prefix[0].length);
      } else if (audio.type === "binary" && ArrayBuffer.isView(audio.data)) {
        data = Buffer.from(audio.data).toString("base64");
      } else {
        throw new Error("不支持的音频输入格式");
      }
      data = data.replace(/\s/g, "");
      if (!data) throw new Error("音频内容为空");
      if (data.length > MAX_BASE64_LENGTH) throw new Error("音频过大，转为 Base64 后不能超过 100 MB");
      if (Buffer.from(data, "base64").byteLength > MAX_RAW_SIZE) throw new Error("音频文件不能超过 75 MB");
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
    const status = typeof payload.status === "string" ? payload.status : "";
    if (status === "failed" || status === "cancelled" || status === "canceled") {
      const failure = new Error("语音识别失败：" + errorDetail(this, payload.error, "任务状态为 " + status));
      Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (status && status !== "completed") throw new Error("语音识别任务未完成，状态：" + status);
    const output = payload.output && typeof payload.output === "object" ? payload.output : payload;
    const outputStatus = typeof output.status === "string" ? output.status : "";
    if (outputStatus === "failed") {
      const failure = new Error("语音识别失败：" + errorDetail(this, output.error ?? payload.error, "任务执行失败"));
      Object.assign(failure, { code: "MEDIA_TASK_FAILED" });
      throw failure;
    }
    if (outputStatus && outputStatus !== "completed") throw new Error("语音识别任务未完成，状态：" + outputStatus);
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
