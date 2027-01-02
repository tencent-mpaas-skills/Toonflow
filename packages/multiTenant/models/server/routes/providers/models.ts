import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "@toonflow/multi-tenant-scaffold/host/control";
import { validateFields } from "@toonflow/multi-tenant-scaffold/host/lib/middleware";
import { success } from "@toonflow/multi-tenant-scaffold/host/lib/responseFormat";

type TextProviderModel = { id: string; label: string; contextWindow?: number; maxOutputTokens?: number };
type RawModel = Record<string, unknown>;

const nonTextModelPattern = /(image|video|audio|speech|tts|asr|music|embedding|embed|rerank|3d|voice|dubbing|avatar|ocr|translat|paint|drawing)/i;
const textModelPattern = /(text|llm|chat|language|completion)/i;

const apiUrlSchema = z.url().refine(value => {
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
}, "请填写不含查询参数的 HTTP API 基础地址");
const headersSchema = z.record(
  z.string().regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/, "请求头名称无效"),
  z.string().regex(/^[\t\x20-\x7e\x80-\xff]*$/, "请求头值包含无效字符"),
).refine(headers => new Set(Object.keys(headers).map(name => name.toLowerCase())).size === Object.keys(headers).length, "请求头名称不能重复（不区分大小写）");

const inputSchema = {
  apiUrl: apiUrlSchema,
  protocol: z.enum(["openai-completions", "openai-responses", "anthropic-messages"]),
  apiKey: z.string().max(8192).optional(),
  headers: headersSchema.optional(),
};

function positiveInteger(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
    if (typeof value === "string" && /^\d+$/.test(value.trim())) {
      const parsed = Number(value.trim());
      if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return undefined;
}

function modelLabel(item: RawModel, id: string) {
  for (const key of ["display_name", "displayName", "name"]) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return id;
}

function modelLimits(item: RawModel) {
  const contextWindow = positiveInteger(item.contextWindow, item.context_window, item.context_length, item.contextLength,
    item.inputTokenLimit, item.input_token_limit);
  const maxOutputTokens = positiveInteger(item.maxOutputTokens, item.max_output_tokens, item.maxOutputTokens,
    item.outputTokenLimit, item.output_token_limit, item.max_tokens, item.maxTokens);
  return { contextWindow, maxOutputTokens };
}

function explicitModelKind(item: RawModel): "text" | "other" | undefined {
  const raw = [item.type, item.modelType, item.model_type, item.category].find(value => typeof value === "string" && value.trim());
  if (typeof raw !== "string") return undefined;
  if (nonTextModelPattern.test(raw)) return "other";
  if (textModelPattern.test(raw)) return "text";
  return undefined;
}

// 仅保留文本模型：优先看模型声明的类型；TokenHub 等 /models 不返回类型但提供 context_length 与
// max_output_tokens 的接口，按同时具备上下文窗口与最大输出 Token 识别文本对话模型。
function selectTextModels(items: RawModel[]) {
  const hasContextField = items.some(item => ["context_length", "contextLength", "context_window", "contextWindow", "inputTokenLimit"].some(key => Object.hasOwn(item, key)));
  const hasOutputField = items.some(item => ["max_output_tokens", "maxOutputTokens", "outputTokenLimit"].some(key => Object.hasOwn(item, key)));
  const limitsIndicateText = hasContextField && hasOutputField;
  return items.filter(item => {
    const kind = explicitModelKind(item);
    if (kind === "other") return false;
    if (kind === "text") return true;
    if (!limitsIndicateText) return true;
    const { contextWindow, maxOutputTokens } = modelLimits(item);
    return contextWindow !== undefined && maxOutputTokens !== undefined;
  });
}

function providerBaseUrl(apiUrl: string, protocol: string) {
  const url = new URL(apiUrl);
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  if (protocol === "anthropic-messages") url.pathname = url.pathname.replace(/\/v1$/, "") || "/";
  else if (url.pathname === "/") url.pathname = "/v1";
  return url.href.replace(/\/+$/, "");
}

export async function fetchTextProviderModels(
  { apiUrl, protocol, apiKey = "", headers: customHeaders }: { apiUrl: string; protocol: string; apiKey?: string; headers?: Record<string, string> },
  signal?: AbortSignal,
) {
  const url = new URL(providerBaseUrl(apiUrl, protocol));
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${protocol === "anthropic-messages" ? "/v1" : ""}/models`;
  const headers = new Headers({ Accept: "application/json" });
  if (protocol === "anthropic-messages") {
    headers.set("anthropic-version", "2023-06-01");
    headers.set("x-api-key", apiKey);
    url.searchParams.set("limit", "1000");
  } else if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
  for (const [name, value] of Object.entries(customHeaders ?? {})) headers.set(name, value);

  const models = new Map<string, TextProviderModel>();
  const cursors = new Set<string>();
  const timeoutSignal = AbortSignal.timeout(30000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  while (true) {
    const response = await fetch(url, { headers, signal: requestSignal, redirect: "error" }).catch((cause: unknown) => {
      if (signal?.aborted) throw cause;
      throw Object.assign(new Error("模型列表获取失败，请检查网络连接或接口地址"), { status: 502 });
    });
    if (!response.ok) throw Object.assign(new Error(`模型列表获取失败（HTTP ${response.status}），请检查接口地址、连接协议和密钥是否正确`), { status: 502 });
    const result = z.object({
      data: z.array(z.record(z.string(), z.unknown())),
      has_more: z.boolean().optional(), last_id: z.string().nullable().optional(),
    }).parse(await response.json());
    for (const item of selectTextModels(result.data)) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id) throw Object.assign(new Error("获取到的模型列表包含无效的模型 ID"), { status: 502 });
      const { contextWindow, maxOutputTokens } = modelLimits(item);
      models.set(id, { id, label: modelLabel(item, id),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}) });
    }
    const cursor = protocol === "anthropic-messages" && result.has_more ? result.last_id : undefined;
    if (protocol === "anthropic-messages" && result.has_more && !cursor) throw Object.assign(new Error("模型列表缺少分页游标，无法继续获取后续模型"), { status: 502 });
    if (!cursor) break;
    if (cursors.has(cursor)) throw Object.assign(new Error("模型列表返回了重复的分页游标，已停止获取后续模型"), { status: 502 });
    cursors.add(cursor);
    url.searchParams.set("after_id", cursor);
  }
  return [...models.values()];
}

export default Router().post("/", validateFields(inputSchema), async (req, res) => {
  requireAdmin(req);
  const { apiUrl, protocol, apiKey, headers } = req.body as { apiUrl: string; protocol: string; apiKey?: string; headers?: Record<string, string> };
  const controller = new AbortController();
  res.set("Cache-Control", "no-store");
  const abort = () => controller.abort();
  res.on("close", abort);
  try {
    const data = await fetchTextProviderModels({ apiUrl, protocol, apiKey, headers }, controller.signal);
    res.json(success(data));
  } finally { res.off("close", abort); }
});
