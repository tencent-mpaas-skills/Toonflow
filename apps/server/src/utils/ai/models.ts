import { t } from "@/lib/i18n";
import { z } from "zod";
import { fetchedModelIconSchema } from "@/utils/ai/modelIcon";
import { getProviderBaseUrl, modelUpstreamPriceSchema } from "@/utils/ai/provider";
import type { ProviderModelPrice } from "@toonflow/providers/model";

type ProviderModel = { id: string; label: string; icon?: string; contextWindow?: number; maxOutputTokens?: number; upstreamPrice?: ProviderModelPrice };
type RawModel = Record<string, unknown>;

const nonTextModelPattern = /(image|video|audio|speech|tts|asr|music|embedding|embed|rerank|3d|voice|dubbing|avatar|ocr|translat|paint|drawing)/i;
const textModelPattern = /(text|llm|chat|language|completion)/i;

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

// 文本供应商只保留文本模型：优先看模型声明的类型；像 TokenHub 这类 /models 不返回类型、但给出
// context_length 与 max_output_tokens 的接口，按同时具备上下文窗口与最大输出 Token 判断是否为文本对话模型。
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

export async function fetchProviderModels({ apiUrl, protocol, apiKey, headers: customHeaders, signal }: { apiUrl: string; protocol: string; apiKey: string; headers?: Record<string, string>; signal?: AbortSignal }) {
  const url = new URL(getProviderBaseUrl(apiUrl, protocol));
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${protocol === "anthropic-messages" ? "/v1" : ""}/models`;
  const headers = new Headers({ Accept: "application/json" });
  if (protocol === "anthropic-messages") {
    headers.set("anthropic-version", "2023-06-01");
    headers.set("x-api-key", apiKey);
    url.searchParams.set("limit", "1000");
  } else if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
  for (const [name, value] of Object.entries(customHeaders ?? {})) headers.set(name, value);

  const models = new Map<string, ProviderModel>();
  const cursors = new Set<string>();
  const timeoutSignal = AbortSignal.timeout(30000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  while (true) {
    const response = await fetch(url, { headers, signal: requestSignal, redirect: "error" });
    if (!response.ok) throw new Error(t`模型列表获取失败（HTTP ${response.status}），请检查 API 地址、连接协议和密钥是否正确。`);
    const result = z.object({
      data: z.array(z.record(z.string(), z.unknown())),
      has_more: z.boolean().optional(), last_id: z.string().nullable().optional(),
    }).parse(await response.json());
    for (const item of selectTextModels(result.data)) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id) throw new Error("获取到的模型列表包含无效的模型 ID，无法正常加载。");
      const icon = fetchedModelIconSchema.safeParse(item.icon).data;
      const upstreamPrice = modelUpstreamPriceSchema.safeParse(item.upstreamPrice).data;
      const { contextWindow, maxOutputTokens } = modelLimits(item);
      models.set(id, { id, label: modelLabel(item, id),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(icon ? { icon } : {}),
        ...(upstreamPrice?.mode === "perMillionTokens" && !models.has(id) ? { upstreamPrice } : {}) });
    }
    const cursor = protocol === "anthropic-messages" && result.has_more ? result.last_id : undefined;
    if (protocol === "anthropic-messages" && result.has_more && !cursor) throw new Error("模型列表缺少分页游标，无法继续获取后续模型。");
    if (!cursor) break;
    if (cursors.has(cursor)) throw new Error("模型列表返回了重复的分页游标，已停止获取后续模型。");
    cursors.add(cursor);
    url.searchParams.set("after_id", cursor);
  }
  return [...models.values()];
}
