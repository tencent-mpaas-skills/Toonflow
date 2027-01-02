import { IconArrowsDiagonal, IconBackground, IconEraser, IconSparkles, IconWand, IconZoomScan } from "@tabler/icons-vue";
import type { MediaTool, MediaToolContext, MediaToolResult, ToolFormRule } from "@toonflow/node-shared/mediaTools";
import wandToolEditor from "@toonflow/node-shared/wandToolEditor";
import { findNodeModel, getNodeModelIdentity, type useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import { imageTypes } from "./imageSequenceTools";

type NodeAi = ReturnType<typeof useNodeAi>;

const IMAGE_OUTPUT = (label: string) => [{ mimeType: "image/png", label }];
const common = { group: "WAND 图片工具", editor: wandToolEditor, sourceMimeTypes: imageTypes };

export const wandImageTools: MediaTool[] = [
  {
    ...common,
    id: "wandImageSuperResolution",
    label: "WAND 图像超分",
    actionLabel: "开始超分",
    icon: IconZoomScan,
    toolModel: { providerId: "tokenhubWandImageSuperResolution", modelId: "wand-image-super-resolution" },
    description: "智能识别画面内容与轮廓并高清重建细节，将低分辨率图片放大为高分辨率；支持按倍率、固定宽高或指定长/短边超分。",
    filterRules(rules: ToolFormRule[], values: Record<string, unknown>) {
      const mode = typeof values.mode === "string" ? values.mode : "percent";
      return rules.filter(rule => {
        if (rule.field === "percent") return mode === "percent";
        if (rule.field === "width" || rule.field === "height") return mode === "fixed";
        if (rule.field === "longSide" || rule.field === "shortSide") return mode === "aspect";
        return true;
      });
    },
    outputs: IMAGE_OUTPUT("WAND 图像超分"),
  },
  {
    ...common,
    id: "wandImageErase",
    label: "WAND 大模型图像擦除 Agent",
    actionLabel: "开始擦除",
    icon: IconEraser,
    toolModel: { providerId: "tokenhubWandImageErase", modelId: "wand-image-erase" },
    description: "通过自然语言描述要移除的目标，由大模型自动定位、规划擦除并质检补擦，最高支持 4K；无需提供坐标或蒙版。",
    outputs: IMAGE_OUTPUT("WAND 大模型图像擦除 Agent"),
  },
  {
    ...common,
    id: "wandImageBeauty",
    label: "WAND 大模型图像美颜 Agent",
    actionLabel: "开始美颜",
    icon: IconSparkles,
    toolModel: { providerId: "tokenhubWandImageBeauty", modelId: "wand-image-beauty" },
    description: "用自然语言描述美颜诉求，由大模型自动规划处理并保持五官、构图不变；适用于人像图片。",
    outputs: IMAGE_OUTPUT("WAND 大模型图像美颜 Agent"),
  },
  {
    ...common,
    id: "wandImageOutpainting",
    label: "WAND AI 扩图",
    actionLabel: "开始扩图",
    icon: IconArrowsDiagonal,
    toolModel: { providerId: "tokenhubWandImageOutpainting", modelId: "wand-image-outpainting" },
    description: "以原图为参考向外扩展并自然补全边缘画面，保留原图内容；可指定目标宽高比或输出宽高（单边 128~4096，短边不超过 2048，最大 4096x2048）。",
    filterRules(rules: ToolFormRule[], values: Record<string, unknown>) {
      const toDim = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
      const width = toDim(values.width);
      const height = toDim(values.height);
      const ratio = typeof values.aspectRatio === "string" && /^\d+:\d+$/.test(values.aspectRatio) ? values.aspectRatio.split(":").map(Number) as [number, number] : null;
      let maxWidth = 4096;
      let maxHeight = 4096;
      if (height !== null && height > 2048) maxWidth = 2048;
      if (width !== null && width > 2048) maxHeight = 2048;
      if (ratio && width !== null && height === null) {
        const [rw, rh] = ratio;
        maxWidth = Math.max(128, Math.min(4096, Math.floor(4096 * rw / rh), rh >= rw ? 2048 : Math.floor(2048 * rw / rh)));
      } else if (ratio && height !== null && width === null) {
        const [rw, rh] = ratio;
        maxHeight = Math.max(128, Math.min(4096, Math.floor(4096 * rh / rw), rw > rh ? 2048 : Math.floor(2048 * rh / rw)));
      } else if (ratio && width === null && height === null) {
        const [rw, rh] = ratio;
        maxWidth = Math.max(128, Math.min(4096, Math.floor(4096 * rw / rh), rh >= rw ? 2048 : Math.floor(2048 * rw / rh)));
        maxHeight = Math.max(128, Math.min(4096, Math.floor(4096 * rh / rw), rw > rh ? 2048 : Math.floor(2048 * rh / rw)));
      } else if (height !== null && width === null) {
        maxWidth = height > 2048 ? 2048 : 4096;
      } else if (width !== null && height === null) {
        maxHeight = width > 2048 ? 2048 : 4096;
      }
      return rules.map(rule => {
        if (rule.field === "width") return { ...rule, props: { ...(rule.props ?? {}), max: maxWidth } };
        if (rule.field === "height") return { ...rule, props: { ...(rule.props ?? {}), max: maxHeight } };
        return rule;
      });
    },
    outputs: IMAGE_OUTPUT("WAND AI 扩图"),
  },
  {
    ...common,
    id: "wandImageCutout",
    label: "WAND AI 抠图",
    actionLabel: "开始抠图",
    icon: IconBackground,
    toolModel: { providerId: "tokenhubWandImageCutout", modelId: "wand-image-cutout" },
    description: "识别主体并分离背景，输出边缘过渡自然的透明底图；提供 1.0-lite（速度最快）与 1.0-flash（质量-速度平衡）两档。",
    outputs: IMAGE_OUTPUT("WAND AI 抠图"),
  },
  {
    ...common,
    id: "wandImageRepair",
    label: "WAND 图像修复",
    actionLabel: "开始修复",
    icon: IconWand,
    toolModel: { providerId: "tokenhubWandImageRepair", modelId: "wand-image-repair" },
    description: "自动检测并修复图片划痕、污渍、噪点、伪影与模糊，让受损图片自然还原；无需额外参数。",
    outputs: IMAGE_OUTPUT("WAND 图像修复"),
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

export async function runWandImageTool(tool: MediaTool, context: MediaToolContext, ai: NodeAi): Promise<MediaToolResult[]> {
  const values = context.values;
  if (!context.source.url || !/^image\//i.test(context.source.mimeType)) throw new Error("请选择图片素材");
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
    images: [{ path: context.source.url, mimeType: context.source.mimeType }],
    ...(Object.keys(other).length ? { other } : {}),
  }, context.signal);
  return results.map(item => ({ path: item.path, mimeType: item.mimeType, label: tool.label }));
}
