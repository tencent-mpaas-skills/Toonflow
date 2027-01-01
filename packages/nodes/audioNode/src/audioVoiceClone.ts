import { IconMicrophone2 } from "@tabler/icons-vue";
import { markMessages } from "@toonflow/i18n/vue";
import type { MediaTool } from "@toonflow/node-shared/mediaTools";
import { audioGroups } from "./audioEffects";

export const voiceCloneTools = markMessages<MediaTool[]>([
  {
    id: "voiceClone",
    group: audioGroups.clone,
    label: "WAND 复刻声音",
    actionLabel: "开始复刻",
    icon: IconMicrophone2,
    fields: [
      { key: "model", label: "模型", type: "text", value: "" },
      { key: "voiceName", label: "音色名称", type: "text", value: "" },
      { key: "text", label: "试听文本", type: "textarea", value: "" },
      { key: "voiceId", label: "自定义音色 ID", type: "text", value: "" },
      { key: "other", label: "模型参数", type: "text", value: "{}" },
    ],
    outputs: [{ mimeType: "audio/mpeg", label: "试听音频" }],
  },
]);
