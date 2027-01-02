import { z } from "zod";
import { getChannel } from "@/utils/channel";
import type { Vendor, VendorKind } from "@/utils/channel/types";
import { validateMediaProviderSource, validateTextProviderSource } from "@/utils/media/provider";
import { tencentTokenHubMediaSource } from "@/utils/media/tencentTokenHubMediaSource";
import { decodeText } from "@/utils/plugins/install";
import { downloadPublicFile } from "@/utils/workspace/download";

export const listSchema = z.strictObject({ kind: z.enum(["language", "media"]) });
export const sourceSchema = listSchema.extend({ id: z.string().max(96).regex(/^[a-z][a-zA-Z0-9]*$/) });

const tencentTokenHubSource = `const rules = [
  {
    type: "input",
    field: "apiKey" as const,
    title: "API Key",
    value: "",
    props: { type: "password", showPassword: true, autocomplete: "off" },
  },
];

export default {
  id: "tencentTokenHub" as const,
  label: "Tencent TokenHub",
  version: "1.0.0",
  apiUrl: "https://tokenhub.tencentmaas.com/v1",
  protocol: "openai-completions",
  readme: "腾讯云大模型服务平台 TokenHub，兼容 OpenAI 协议。填写 API Key 后点击「获取模型」，将调用 /models 动态获取文本模型，并填充上下文窗口与最大输出 Token。",
  rules,
  models: [],
} satisfies ProviderDefinition<typeof rules>;
`;

const localVendors: Record<VendorKind, Vendor[]> = {
  language: [{
    id: "tencentTokenHub",
    name: "Tencent TokenHub",
    description: "腾讯云 TokenHub 大模型服务平台，兼容 OpenAI 协议，支持调用 /models 动态获取文本模型列表。",
    updateTime: 1798761600000,
    version: "1.0.0",
  }],
  media: [{
    id: "tencentTokenHub",
    name: "Tencent TokenHub",
    description: "腾讯云 TokenHub 内置媒体供应商，包含图片、视频、音频与 WAND 工具模型，填写 API Key 即可使用。",
    updateTime: 1798761600000,
    version: "2.0.0",
  }],
};

const localSources: Record<VendorKind, Record<string, string>> = {
  language: { tencentTokenHub: tencentTokenHubSource },
  media: { tencentTokenHub: tencentTokenHubMediaSource },
};

export function getLocalVendors(kind: VendorKind): Vendor[] {
  return localVendors[kind] ?? [];
}

// 链接只用于下载源码；单机安装和多租户解析分别在各自入口校验、保存。
export async function downloadSource(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(30000);
  const bytes = await downloadPublicFile(url.trim(), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, maxBytes: 1024 * 1024, label: "供应商文件",
  }).catch(cause => {
    signal?.throwIfAborted();
    if (timeout.aborted) throw Object.assign(new Error("供应商文件下载超时（30 秒），请检查网络后重试"), { status: 504 });
    if (cause instanceof Error && "status" in cause) throw cause;
    throw Object.assign(new Error("供应商文件下载连接失败，请检查文件链接、网络或 HTTPS 证书", { cause }), { status: 502 });
  });
  const source = decodeText(bytes);
  if (!source.trim() || /^\s*(?:<|[\[{])/.test(source)) {
    throw Object.assign(new Error("链接返回的内容不是供应商代码，请使用 .ts 文件直链，不要填写中转站地址或 API Base URL"), { status: 400 });
  }
  return source;
}

function describeSource(id: string, kind: VendorKind, source: string) {
  // ACT: 在线源码只做 AST 校验，用户安装后才沿已有供应商运行入口加载。
  const parsed = kind === "language" ? validateTextProviderSource(source) : validateMediaProviderSource(source);
  if (parsed.id !== id || id.toLowerCase() === "toonflow") {
    throw Object.assign(new Error("供应商源码 ID 与所选供应商不一致或使用了账号保留 ID"), { status: 502 });
  }
  if ("configuration" in parsed) {
    const { configuration, ...metadata } = parsed;
    return { source, provider: { ...metadata, ...configuration } };
  }
  return { source, provider: parsed };
}

export async function getSource(id: string, kind: VendorKind, signal?: AbortSignal) {
  const local = localSources[kind]?.[id];
  if (local) return describeSource(id, kind, local);
  const { source } = await getChannel().getVendorSource(id, kind, { signal });
  return describeSource(id, kind, source);
}
