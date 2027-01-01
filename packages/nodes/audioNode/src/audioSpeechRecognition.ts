import { IconLanguage, IconTextRecognition } from "@tabler/icons-vue";
import { markMessages } from "@toonflow/i18n/vue";
import type { MediaTool } from "@toonflow/node-shared/mediaTools";

const hyAsrMimeTypes = [
  "audio/wav", "audio/x-wav", "audio/wave",
  "audio/mpeg", "audio/mp3",
  "audio/mp4", "audio/x-m4a", "audio/m4a",
  "audio/aac", "audio/amr", "audio/silk",
  "audio/speex", "audio/x-speex",
  "audio/pcm", "audio/l16",
];

const wandAsrMimeTypes = [
  "audio/wav", "audio/x-wav", "audio/wave",
  "audio/mpeg", "audio/mp3",
  "audio/ogg", "audio/opus",
  "audio/mp4", "audio/x-m4a", "audio/m4a",
  "audio/aac", "audio/amr", "audio/flac", "audio/x-flac",
  "audio/pcm", "audio/l16", "audio/webm",
];

export const speechRecognitionTools = markMessages<MediaTool[]>([
  {
    id: "browserTranscribe",
    group: "语音转文字",
    label: "语音转文字（浏览器）",
    actionLabel: "开始转文字",
    icon: IconTextRecognition,
    outputs: [{ mimeType: "text/plain", label: "识别文本" }],
  },
  {
    id: "wandHyAsr",
    group: "语音转文字",
    label: "WAND Hy ASR 3.0",
    actionLabel: "开始识别",
    icon: IconLanguage,
    sourceMimeTypes: hyAsrMimeTypes,
    fields: [{ key: "model", label: "模型", type: "text", value: "" }],
    outputs: [{ mimeType: "text/plain", label: "识别文本" }],
  },
  {
    id: "wandAsr",
    group: "语音转文字",
    label: "WAND ASR V1",
    actionLabel: "开始识别",
    icon: IconLanguage,
    sourceMimeTypes: wandAsrMimeTypes,
    fields: [
      { key: "model", label: "模型", type: "text", value: "" },
      { key: "other", label: "模型参数", type: "text", value: "{}" },
    ],
    outputs: [{ mimeType: "text/plain", label: "识别文本" }],
  },
]);
