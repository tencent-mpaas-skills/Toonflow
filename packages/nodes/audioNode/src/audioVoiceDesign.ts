import { IconWand } from "@tabler/icons-vue";
import { markMessages } from "@toonflow/i18n/vue";
import type { MediaTool } from "@toonflow/node-shared/mediaTools";
import { audioGroups } from "./audioEffects";

export const voiceDesignTools = markMessages<MediaTool[]>([
  {
    id: "voiceDesign",
    group: audioGroups.clone,
    label: "WAND 设计声音",
    actionLabel: "开始设计",
    icon: IconWand,
    requiresSource: false,
    fields: [
      { key: "model", label: "模型", type: "text", value: "" },
      { key: "voiceName", label: "音色名称", type: "text", value: "" },
      { key: "prompt", label: "音色描述", type: "textarea", value: "" },
      { key: "text", label: "试听文本", type: "textarea", value: "" },
      { key: "other", label: "模型参数", type: "text", value: "{}" },
    ],
    outputs: [{ mimeType: "audio/mpeg", label: "试听音频" }],
  },
]);
