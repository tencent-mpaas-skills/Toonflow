import { IconEar, IconMicrophone } from "@tabler/icons-vue";
import type { MediaTool, MediaToolContext, MediaToolResult, ToolFormRule } from "@toonflow/node-shared/mediaTools";
import wandToolEditor from "@toonflow/node-shared/wandToolEditor";
import { findNodeModel, getNodeModelIdentity, type useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";

type NodeAi = ReturnType<typeof useNodeAi>;
const CONTAINER_CODECS: Record<string, string[]> = { m4a: ["aac", "mp3", "ac3"], mp3: ["mp3"], flac: ["flac"], ogg: ["flac"] };

function allowedCodecs(container: unknown) {
  return CONTAINER_CODECS[typeof container === "string" ? container : "m4a"] ?? CONTAINER_CODECS.m4a!;
}
function normalizeCodec(values: Record<string, unknown>) {
  const allowed = allowedCodecs(values.container);
  if (typeof values.codec !== "string" || !allowed.includes(values.codec)) return { ...values, codec: allowed[0]! };
  return values;
}
function filterCodecOptions(rules: ToolFormRule[], values: Record<string, unknown>) {
  const allowed = allowedCodecs(values.container);
  return rules.map(rule => rule.field === "codec"
    ? { ...rule, options: (rule.options ?? []).filter(option => allowed.includes(String(option.value))) }
    : rule);
}

export const wandAudioTools: MediaTool[] = [
  {
    id: "wandAudioDenoise",
    group: "WAND 音频工具",
    label: "WAND 音频降噪",
    actionLabel: "开始降噪",
    icon: IconEar,
    editor: wandToolEditor,
    sourceMimeTypes: ["audio/*"],
    toolModel: { providerId: "tokenhubWandAudioDenoise", modelId: "wand-audio-denoise" },
    description: "智能识别并消除设备底噪与环境噪声，保留并增强人声；支持选择输出封装格式、编码与采样率。",
    filterRules: filterCodecOptions,
    normalizeValues: normalizeCodec,
    outputs: [{ mimeType: "audio/mp4", label: "WAND 音频降噪" }],
  },
  {
    id: "wandAudioSeparate",
    group: "WAND 音频工具",
    label: "WAND 人声背景声分离",
    actionLabel: "开始分离",
    icon: IconMicrophone,
    editor: wandToolEditor,
    sourceMimeTypes: ["audio/*"],
    toolModel: { providerId: "tokenhubWandAudioSeparate", modelId: "wand-audio-separate" },
    description: "将音频中的人声与背景声（含伴奏）智能分离，按场景与音轨组合输出目标音频；一次任务产出一条音轨。",
    filterRules(rules: ToolFormRule[], values: Record<string, unknown>) {
      const scene = typeof values.scene === "string" ? values.scene : "Normal";
      return filterCodecOptions(rules, values).map(rule => {
        if (rule.field === "track" && scene === "Music") {
          return { ...rule, options: (rule.options ?? []).filter(option => option.value !== "Sound") };
        }
        return rule;
      });
    },
    normalizeValues(values: Record<string, unknown>) {
      const next = normalizeCodec({ ...values });
      if (next.scene !== "Music") return next;
      const track = Array.isArray(next.track) ? next.track.filter(item => typeof item === "string") : [];
      const valid = track.length === 1 && (track[0] === "Vocal" || track[0] === "Background");
      if (valid) return next;
      return { ...next, track: track.includes("Background") ? ["Background"] : ["Vocal"] };
    },
    outputs: [{ mimeType: "audio/mp4", label: "WAND 人声背景声分离" }],
  },
];

function parseOther(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== "" && item !== null && item !== undefined));
  } catch {
    throw new Error("模型参数格式无效，请重新打开面板检查");
  }
}

export async function runWandAudioTool(tool: MediaTool, context: MediaToolContext, ai: NodeAi): Promise<MediaToolResult[]> {
  const values = context.values;
  if (!context.source.url || !/^audio\//i.test(context.source.mimeType)) throw new Error("请选择音频素材");
  const modelKey = typeof values.model === "string" ? values.model : "";
  const items = await ai.getMediaModels(context.signal);
  let choice = modelKey ? findNodeModel(items, modelKey) : undefined;
  if (!choice && tool.toolModel) choice = items.find(item => item.type === "tool" && item.modelId === tool.toolModel!.modelId);
  if (!choice || choice.type !== "tool") throw new Error("所选模型不存在或不是工具模型，请重新选择");
  const other = parseOther(values.other);
  const results = await ai.generateTool({
    ...getNodeModelIdentity(choice),
    directory: context.directory,
    outputDirectory: context.outputDirectory,
    prompt: tool.label,
    audios: [{ path: context.source.url, mimeType: context.source.mimeType }],
    ...(Object.keys(other).length ? { other } : {}),
  }, context.signal);
  return results.map(item => ({ path: item.path, mimeType: item.mimeType, label: tool.label }));
}
