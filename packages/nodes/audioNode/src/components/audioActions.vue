<template>
  <mediaToolDialog ref="toolDialog" :file="file" :src="src" :disabled="disabled" :run="runTool" />
</template>

<script setup lang="ts">
import { computed, provide, ref } from "vue";
import { IconAdjustments, IconArrowsJoin, IconPlayerTrackPrev, IconChartBar, IconEar, IconFilter, IconGauge, IconMicrophone, IconMusic, IconRepeat, IconScissors, IconVolume, IconWaveSine } from "@tabler/icons-vue";
import { t } from "@toonflow/i18n/vue";
import { useNodeAsr, type NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { findNodeModel, getNodeModelIdentity, useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import type { MediaTool, MediaToolContext, MediaToolResult, MediaToolRunner, MediaToolSelection } from "@toonflow/node-shared/mediaTools";
import { getPlatformName } from "@toonflow/node-shared/groupNodeModels";
import { runMediaJob } from "@toonflow/node-shared/mediaModelJob";
import mediaToolDialog from "@toonflow/node-shared/mediaToolDialog";
import { getPcmOptions, isPcmMimeType, pcmToWav, type PcmOptions } from "@toonflow/node-shared/pcmPreview";
import { audioSourceTools, runAudioSourceTool } from "@toonflow/node-video/soundTools";
import { audioEffects, audioGroups, clipTool, runAudioTool, speedTool, splitTool } from "../audioEffects";
import { voiceCloneTools } from "../audioVoiceClone";
import { voiceDesignTools } from "../audioVoiceDesign";
import { speechRecognitionTools } from "../audioSpeechRecognition";
import { wandAudioTools, runWandAudioTool } from "../audioWandTools";
import { audioPresets } from "../audioPresets";
import { readAudioCuts } from "../audioProcessing";
import { processSpeechTool, separateAudio, separationTool, speechTools } from "../audioSeparation";
import audioEffectEditor from "./audioEffectEditor.vue";
import voiceDesignEditor from "./voiceDesignEditor.vue";
import hyAsrEditor from "./hyAsrEditor.vue";
import wandAsrEditor from "./wandAsrEditor.vue";
import voiceCloneEditor from "./voiceCloneEditor.vue";
import waveformVideoEditor from "./waveformVideoEditor.vue";

const props = defineProps<{ file?: NodeMediaValue; src: string; disabled?: boolean }>();
const pcmOptions = defineModel<Partial<PcmOptions>>("pcmOptions", { default: () => ({}) });
provide("audioEffectPcm", pcmOptions);
const toolDialog = ref<InstanceType<typeof mediaToolDialog>>();
const processing = computed(() => !!toolDialog.value?.busy);
const emit = defineEmits<{ pause: [] }>();
const ai = useNodeAi();
const asr = useNodeAsr();
const icons: Record<string, MediaTool["icon"]> = {
  audioClip: IconScissors, audioSplit: IconScissors, audioSpeed: IconGauge, audioMerge: IconArrowsJoin,
  audioLoop: IconRepeat, audioReverse: IconPlayerTrackPrev, replaceDialogue: IconMicrophone, audioDenoise: IconEar,
  audioFilter: IconFilter, audioGain: IconVolume, audioNormalize: IconChartBar, audioCompress: IconWaveSine,
  audioFade: IconVolume, duckMusic: IconMusic, audioEqualize: IconAdjustments, audioPitch: IconMicrophone,
  audioReverb: IconMusic,
};
function withAudioEditor(tool: MediaTool): MediaTool {
  const presets = tool.presets ?? audioPresets[tool.id]?.map(([label, values]) => ({ label, values }));
  return { ...tool, icon: icons[tool.id], presets, editor: audioEffectEditor };
}
const tools = computed<MediaTool[]>(() => [
  ...wandAudioTools,
  ...audioEffects.map(withAudioEditor),
  ...audioSourceTools.map(tool => tool.id === "remove-silence" ? { ...tool, group: audioGroups.timeline, editor: audioEffectEditor }
    : tool.id === "audio-waveform-video" ? { ...tool, editor: waveformVideoEditor } : tool),
  separationTool, ...speechTools,
  ...voiceCloneTools.map(tool => ({ ...tool, editor: voiceCloneEditor })),
  ...voiceDesignTools.map(tool => ({ ...tool, editor: voiceDesignEditor })),
  ...speechRecognitionTools.map(tool => tool.id === "wandHyAsr" ? { ...tool, editor: hyAsrEditor }
    : tool.id === "wandAsr" ? { ...tool, editor: wandAsrEditor } : tool),
]);


function parseOther(raw: string | number | undefined): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== "" && item !== null && item !== undefined));
  } catch {
    throw new Error("模型参数格式无效，请重新打开面板检查");
  }
}

async function runBrowserTranscribe(context: MediaToolContext): Promise<MediaToolResult[]> {
  const text = await asr.transcribe(context.source.url, { signal: context.signal });
  const recognized = text.trim();
  if (!recognized) throw new Error("音频中未识别到文本");
  const path = `${context.outputDirectory}/transcript.txt`;
  await context.workspace.write(path, recognized, true);
  return [{ path, mimeType: "text/plain", label: "识别文本" }];
}

async function runHyAsr(context: MediaToolContext): Promise<MediaToolResult[]> {
  const values = context.values;
  const modelKey = typeof values.model === "string" ? values.model : "";
  if (!modelKey) throw new Error("请选择语音识别模型");
  const items = await ai.getMediaModels(context.signal);
  const choice = findNodeModel(items, modelKey);
  if (!choice || choice.type !== "tool") throw new Error("所选模型不存在或不是工具模型，请重新选择");
  const results = await ai.generateTool({
    ...getNodeModelIdentity(choice),
    directory: context.directory,
    outputDirectory: context.outputDirectory,
    prompt: "WAND Hy ASR 3.0",
    audios: [{ path: context.source.url, mimeType: context.source.mimeType }],
  }, context.signal);
  return results.map(item => ({ path: item.path, mimeType: item.mimeType, label: "识别文本" }));
}

async function runWandAsr(context: MediaToolContext): Promise<MediaToolResult[]> {
  const values = context.values;
  const modelKey = typeof values.model === "string" ? values.model : "";
  if (!modelKey) throw new Error("请选择语音识别模型");
  const items = await ai.getMediaModels(context.signal);
  const choice = findNodeModel(items, modelKey);
  if (!choice || choice.type !== "tool") throw new Error("所选模型不存在或不是工具模型，请重新选择");
  const other = parseOther(values.other);
  const results = await ai.generateTool({
    ...getNodeModelIdentity(choice),
    directory: context.directory,
    outputDirectory: context.outputDirectory,
    prompt: "WAND ASR V1",
    audios: [{ path: context.source.url, mimeType: context.source.mimeType }],
    ...(Object.keys(other).length ? { other } : {}),
  }, context.signal);
  return results.map(item => ({ path: item.path, mimeType: item.mimeType, label: "识别文本" }));
}

async function runVoiceClone(context: MediaToolContext): Promise<MediaToolResult[]> {
  const values = context.values;
  const modelKey = typeof values.model === "string" ? values.model : "";
  if (!modelKey) throw new Error("请选择复刻模型");
  const items = await ai.getMediaModels(context.signal);
  const choice = findNodeModel(items, modelKey);
  if (!choice || choice.type !== "tool") throw new Error("所选模型不存在或不是工具模型，请重新选择");
  const prompt = String(values.text ?? "").trim();
  if (!prompt) throw new Error("请填写试听文本");
  const voiceId = String(values.voiceId ?? "").trim();
  const other = parseOther(values.other);
  const results = await ai.generateTool({
    ...getNodeModelIdentity(choice),
    directory: context.directory,
    outputDirectory: context.outputDirectory,
    prompt,
    audios: [{ path: context.source.url, mimeType: context.source.mimeType }],
    ...(voiceId ? { voice: voiceId } : {}),
    ...(Object.keys(other).length ? { other } : {}),
  }, context.signal);
  return results.map(item => ({
    path: item.path, mimeType: item.mimeType, label: "试听音频",
    ...(item.voiceId ? { voiceId: item.voiceId } : {}),
  }));
}

async function runVoiceDesign(context: MediaToolContext): Promise<MediaToolResult[]> {
  const values = context.values;
  const modelKey = typeof values.model === "string" ? values.model : "";
  if (!modelKey) throw new Error("请选择设计模型");
  const items = await ai.getMediaModels(context.signal);
  const choice = findNodeModel(items, modelKey);
  if (!choice || choice.type !== "tool") throw new Error("所选模型不存在或不是工具模型，请重新选择");
  const prompt = String(values.prompt ?? "").trim();
  if (!prompt) throw new Error("请填写音色描述");
  const previewText = String(values.text ?? "").trim();
  if (!previewText) throw new Error("请填写试听文本（接口 text 缺省时不生成试听音频，无法生成试听结果）");
  if (previewText.length > 500) throw new Error("试听文本不能超过 500 个字符");
  const voiceName = String(values.voiceName ?? "").trim();
  const other = parseOther(values.other);
  const results = await ai.generateTool({
    ...getNodeModelIdentity(choice),
    directory: context.directory,
    outputDirectory: context.outputDirectory,
    prompt,
    other: {
      ...other,
      previewText,
      ...(voiceName ? { name: voiceName } : {}),
    },
  }, context.signal);
  return results.map(item => ({
    path: item.path, mimeType: item.mimeType, label: "试听音频",
    ...(item.voiceId ? { voiceId: item.voiceId } : {}),
  }));
}

const runTool: MediaToolRunner = async (id, context) => {
  const wandAudioTool = wandAudioTools.find(tool => tool.id === id);
  if (wandAudioTool) return runWandAudioTool(wandAudioTool, context, ai);
  if (id === "browserTranscribe") return runBrowserTranscribe(context);
  if (id === "wandHyAsr") return runHyAsr(context);
  if (id === "wandAsr") return runWandAsr(context);
  if (voiceDesignTools.some(tool => tool.id === id)) return runVoiceDesign(context);
  const pcm = isPcmMimeType(context.source.mimeType) ? getPcmOptions(pcmOptions.value) : undefined;
  if (isPcmMimeType(context.source.mimeType) && !pcm) throw new Error("请先在音频播放器中填写 PCM 采样率、声道数和采样格式");
  if (voiceCloneTools.some(tool => tool.id === id)) return runVoiceClone(context);
  if (id === separationTool.id) return separateAudio(context, pcm);
  if (id === separationTool.id) return separateAudio(context, pcm);
  if (speechTools.some(tool => tool.id === id)) return processSpeechTool(id, context, pcm);
  if (audioSourceTools.some(tool => tool.id === id)) {
    if (!pcm) return runAudioSourceTool(id, context);
    const url = `${context.outputDirectory}/source.wav`;
    const bytes = await context.workspace.read(context.source.url);
    context.signal.throwIfAborted();
    await context.workspace.write(url, pcmToWav(bytes, pcm), true);
    return runAudioSourceTool(id, { ...context, source: { url, mimeType: "audio/wav" } });
  }
  const { directory, source, outputDirectory, attachments, values, signal, reportProgress } = context;
  let results: MediaToolResult[];
  if (getPlatformName()) {
    if (id === splitTool.id) {
      const cuts = readAudioCuts(values.cuts);
      context.reportOutputs?.(Array.from({ length: cuts.length + 1 }, () => ({ mimeType: "audio/wav" })));
    }
    results = await runMediaJob<MediaToolResult[]>("/api/workspaces/processMedia", {
      directory, source: source.url, output: outputDirectory, options: { action: "audio", id, attachments, values, pcm },
    }, signal, reportProgress);
  } else {
    results = await runAudioTool(id, { ...context, pcm, restricted: false });
  }
  if (id === "audioSpeed") results[0]!.label = t`调整播放速度 · ${Number(values.speed)}×`;
  if (id === "audioClip") results[0]!.label = clipTool.label;
  return results;
};

function openTool(choice: MediaToolSelection) {
  if (processing.value || props.disabled) return;
  emit("pause");
  toolDialog.value?.open(choice);
}

function open(id: "audioSpeed" | "audioClip", event: MouseEvent) {
  const tool = [speedTool, clipTool].find(item => item.id === id);
  if (tool && event.currentTarget instanceof HTMLElement) openTool({ tool: withAudioEditor(tool), anchor: event.currentTarget });
}

defineExpose({ open, openTool, processing, audioSourceTools: tools, cancelAndWait: () => toolDialog.value?.cancelAndWait() });
</script>
