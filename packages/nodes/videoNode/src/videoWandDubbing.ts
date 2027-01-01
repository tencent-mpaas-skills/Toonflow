import { IconLanguage } from "@tabler/icons-vue";
import { markMessages } from "@toonflow/i18n/vue";
import type { MediaTool } from "@toonflow/node-shared/mediaTools";

export const wandDubbingTools = markMessages<MediaTool[]>([
  {
    id: "wandDubbing",
    group: "WAND AI 配音",
    label: "WAND AI 配音",
    actionLabel: "开始配音",
    icon: IconLanguage,
    sourceMimeTypes: ["video/mp4", "video/quicktime", "video/x-m4v", "video/x-quicktime"],
    fields: [
      { key: "model", label: "模型", type: "text", value: "" },
      { key: "other", label: "模型参数", type: "text", value: "{}" },
    ],
    outputs: [{ mimeType: "video/mp4", label: "配音视频" }],
  },
]);
