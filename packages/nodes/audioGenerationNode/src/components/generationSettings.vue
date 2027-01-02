<template>
  <el-popover v-model:visible="settingsVisible" trigger="click" placement="top-start" width="min(380px, calc(100vw - 24px))" :disabled="disabled" :showArrow="false" :popperStyle="{ padding: '16px' }">
    <template #reference>
      <el-button class="settingsButton" text size="small" :disabled="disabled" :aria-expanded="settingsVisible" aria-label="音频生成设置">
        <icon-adjustments-horizontal :size="15" aria-hidden="true" />
        <span>{{ isMusic ? (musicModeLabel || '音乐参数') : `${languageLabel} · ${sampleRate / 1000}k · ${format}${voice || voiceIdValue ? ' · 音色' : ''}` }}</span>
        <component :is="settingsVisible ? IconChevronDown : IconChevronUp" :size="14" aria-hidden="true" />
      </el-button>
    </template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <div class="settingsHeader">
        <icon-adjustments-horizontal :size="17" aria-hidden="true" />
        <span>{{ isMusic ? '音乐参数' : '音频参数' }}</span>
      </div>
      <div v-if="!isMusic && voice" class="voiceInfo">
        <span class="fieldLabel">上游音色 ID</span>
        <code>{{ voice }}</code>
      </div>
      <div v-if="!isMusic && hasVoiceRule" class="voiceSection">
        <div class="settingField">
          <span class="fieldLabel">音色 ID</span>
          <el-input
            :modelValue="voiceIdValue"
            :disabled="disabled"
            clearable
            placeholder="输入音色 ID，或在下方已保存音色中选择"
            aria-label="音色 ID"
            @update:modelValue="setVoiceId" />
        </div>
        <div class="voiceLibrary">
          <div class="voiceLibraryHeader">
            <span class="fieldLabel">已保存音色</span>
            <span v-if="loadingVoices" class="voiceHint">读取中…</span>
          </div>
          <div v-if="savedVoices.length" class="voiceList">
            <div v-for="item in savedVoices" :key="item.id" class="voiceItem" :class="{ selected: item.voiceId === voiceIdValue.trim() }">
              <div class="voiceText">
                <span class="voiceName" :title="item.name">{{ item.name }}</span>
                <code :title="item.voiceId">{{ item.voiceId }}</code>
              </div>
              <div class="voiceItemActions">
                <el-button text size="small" :disabled="disabled" @click="selectVoice(item)">{{ item.voiceId === voiceIdValue.trim() ? "已选用" : "选用" }}</el-button>
                <el-button text size="small" :disabled="disabled" @click="previewVoice(item)">{{ previewVoiceId === item.id ? "重播" : "试听" }}</el-button>
              </div>
            </div>
          </div>
          <span v-else-if="voicesLoaded" class="voiceHint">暂无已保存音色；在音频「更多 → WAND 复刻声音 / WAND 设计声音」或连接参考音频合成后会自动保存。</span>
          <audio v-if="previewUrl" ref="previewPlayer" :src="previewUrl" controls preload="none" class="voicePlayer" />
        </div>
      </div>
      <div v-if="!isMusic" class="settingsFields">
        <div class="settingField">
          <span class="fieldLabel">语种</span>
          <el-segmented v-model="language" :options="languageOptions" :disabled="disabled" block aria-label="音频语种" />
        </div>
        <div class="settingField">
          <span class="fieldLabel">采样率</span>
          <el-segmented v-model="sampleRate" :options="sampleRates" :disabled="disabled" block aria-label="音频采样率" />
        </div>
        <div class="settingField">
          <span class="fieldLabel">输出格式</span>
          <el-segmented v-model="format" :options="formats" :disabled="disabled" block aria-label="音频输出格式" />
        </div>
      </div>
      <div v-if="!isMusic" class="settingsSummary">{{ languageLabel }} · {{ sampleRate / 1000 }} kHz · {{ formatLabels[format] ?? format }}</div>
      <modelForm :modelValue="formValue" :rules="formRules" :disabled="disabled" @update:modelValue="updateFormValue" />
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ElButton, ElInput, ElPopover, ElSegmented } from "element-plus";
import { IconAdjustmentsHorizontal, IconChevronDown, IconChevronUp } from "@tabler/icons-vue";
import { useNodeFiles, type NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import modelForm from "@toonflow/node-shared/modelForm";
import { readAudioVoices, type AudioVoice } from "@toonflow/node-shared/audioVoices";
import { showNodeError } from "@toonflow/node-shared/showNodeError";
import { languageOptions, sampleRateOptions, formatOptions } from "../audioSettings";

const props = defineProps<{ model?: NodeMediaModel; voice?: string; disabled?: boolean }>();
const settingsVisible = ref(false);
const language = defineModel<string>("language", { required: true });
const sampleRate = defineModel<number>("sampleRate", { required: true });
const format = defineModel<string>("format", { required: true });
const other = defineModel<Record<string, unknown>>("other", { required: true });
const formatLabels: Record<string, string> = { wav: "WAV", mp3: "MP3", pcm: "PCM", ogg_opus: "Ogg Opus" };
const sampleRates = sampleRateOptions.map(value => ({ label: `${value / 1000}k`, value }));
const formats = formatOptions.map(value => ({ label: value === "ogg_opus" ? "Opus" : formatLabels[value], value }));
const languageLabel = computed(() => languageOptions.find(item => item.value === language.value)?.label ?? language.value);

const files = useNodeFiles();
const savedVoices = ref<AudioVoice[]>([]);
const voicesLoaded = ref(false);
const loadingVoices = ref(false);
const previewUrl = ref("");
const previewVoiceId = ref("");
const previewPlayer = ref<HTMLAudioElement>();
let voicesRequest: Promise<void> | undefined;
let previewLease: { release(): void } | undefined;
let previewBlobUrl = "";

function isVoiceRule(rule: unknown) {
  return !!rule && typeof rule === "object" && (rule as { field?: unknown }).field === "voiceId";
}
const isMusic = computed(() => (props.model?.rules ?? []).some(rule =>
  !!rule && typeof rule === "object" && (rule as { field?: unknown }).field === "musicMode"));
const musicModeLabel = computed(() => {
  const rule = (props.model?.rules ?? []).find(rule =>
    !!rule && typeof rule === "object" && (rule as { field?: unknown }).field === "musicMode") as
    { options?: { label?: string; value?: unknown }[] } | undefined;
  const value = other.value.musicMode;
  return rule?.options?.find(option => option.value === value)?.label ?? (typeof value === "string" ? value : "");
});
const modelId = computed(() => props.model?.modelId ?? "");
const isMinimaxMusic = computed(() => isMusic.value && modelId.value.startsWith("minimax-music"));
const isMurekaMusic = computed(() => isMusic.value && modelId.value.startsWith("mureka-music"));
const isWandMusic = computed(() => isMusic.value && modelId.value === "wand-vega-music-1.0");
const musicMode = computed(() => typeof other.value.musicMode === "string" ? other.value.musicMode : "");
const remakeType = computed(() => typeof other.value.remakeType === "string" ? other.value.remakeType : "");
function musicFieldVisible(field: string): boolean {
  if (isMinimaxMusic.value) {
    const mode = musicMode.value || "auto";
    if (field === "lyrics") return mode === "custom";
    return true;
  }
  if (isMurekaMusic.value) {
    const mode = musicMode.value || "prompt";
    if (field === "lyrics") return mode === "lyrics";
    if (field === "styles") return mode === "prompt";
    if (field === "gender") return mode === "lyrics";
    if (field === "n") return mode !== "instrumental";
    return true;
  }
  if (isWandMusic.value) {
    const mode = musicMode.value || "prompt_to_song";
    if (field === "remakeType") return mode === "remake";
    if (field === "lyrics") return mode === "lyrics_to_song" || (mode === "remake" && (remakeType.value === "remix" || remakeType.value === "adapt"));
    if (field === "gender") return mode === "lyrics_to_song";
    if (field === "duration") return mode === "sound_effect" || mode === "timed_music";
    if (field === "instrumental") return mode === "timed_music";
    if (field === "vocalReference" || field === "melodyReference") return mode === "remake" && remakeType.value === "edit";
    return true;
  }
  return true;
}
const hasVoiceRule = computed(() => (props.model?.rules ?? []).some(isVoiceRule));
const formRules = computed(() => {
  const rules: NonNullable<NodeMediaModel["rules"]> = [];
  for (const rule of props.model?.rules ?? []) {
    if (isVoiceRule(rule)) continue;
    const field = (rule as { field?: unknown } | undefined)?.field;
    if (typeof field === "string" && !musicFieldVisible(field)) continue;
    if (isWandMusic.value && field === "duration") {
      const props_ = (rule as { props?: Record<string, unknown> }).props ?? {};
      rules.push({ ...(rule as Record<string, unknown>), props: { ...props_, max: musicMode.value === "sound_effect" ? 30 : 600 } });
      continue;
    }
    if (isMurekaMusic.value && field === "prompt") {
      const props_ = (rule as { props?: Record<string, unknown> }).props ?? {};
      const maxlength = (musicMode.value || "prompt") === "prompt" ? 2000 : 1024;
      rules.push({ ...(rule as Record<string, unknown>), props: { ...props_, maxlength } });
      continue;
    }
    rules.push(rule);
  }
  return rules;
});
// 切换创作模式/能力时，把当前隐藏字段恢复为模型默认值，避免残留参数导致供应商校验失败。
watch([musicMode, remakeType, () => props.model?.modelId], () => {
  const rules = props.model?.rules ?? [];
  if (!rules.length) return;
  const next = { ...other.value };
  let changed = false;
  for (const rule of rules) {
    if (isVoiceRule(rule)) continue;
    const item = rule as { field?: unknown; value?: unknown } | undefined;
    if (!item || typeof item.field !== "string" || musicFieldVisible(item.field)) continue;
    if (JSON.stringify(next[item.field]) !== JSON.stringify(item.value)) {
      next[item.field] = item.value;
      changed = true;
    }
  }
  if (changed) other.value = next;
}, { immediate: true, flush: "sync" });
const voiceIdValue = computed(() => typeof other.value.voiceId === "string" ? other.value.voiceId : "");
const formValue = computed(() => {
  const { voiceId: _voiceId, ...rest } = other.value;
  return rest;
});

function setVoiceId(value: string) {
  other.value = { ...other.value, voiceId: value ?? "" };
}

function updateFormValue(value: Record<string, unknown>) {
  other.value = hasVoiceRule.value ? { ...value, voiceId: voiceIdValue.value } : { ...value };
}

function selectVoice(item: AudioVoice) {
  if (props.disabled) return;
  other.value = { ...other.value, voiceId: item.voiceId };
}

function loadVoices() {
  if (voicesRequest) return voicesRequest;
  loadingVoices.value = true;
  voicesRequest = (async () => {
    try {
      savedVoices.value = await readAudioVoices(files.getWorkspaceFiles());
    } catch (error) {
      console.warn("[音频参数] 读取音色素材失败", error);
    } finally {
      voicesLoaded.value = true;
      loadingVoices.value = false;
      voicesRequest = undefined;
    }
  })();
  return voicesRequest;
}

function releasePreview() {
  previewPlayer.value?.pause();
  previewLease?.release();
  previewLease = undefined;
  if (previewBlobUrl) {
    URL.revokeObjectURL(previewBlobUrl);
    previewBlobUrl = "";
  }
}

async function previewVoice(item: AudioVoice) {
  if (props.disabled) return;
  releasePreview();
  previewUrl.value = "";
  try {
    const workspace = files.getWorkspaceFiles();
    const lease = workspace.acquireUrl?.(item.demoPath, item.mimeType);
    if (lease) {
      previewLease = lease;
      previewUrl.value = await lease.url;
    } else {
      const content = await workspace.read(item.demoPath);
      previewBlobUrl = URL.createObjectURL(new Blob([content], { type: item.mimeType }));
      previewUrl.value = previewBlobUrl;
    }
    previewVoiceId.value = item.id;
    await nextTick();
    await previewPlayer.value?.play().catch(() => {});
  } catch (error) {
    showNodeError(error, "试听音色失败");
  }
}

watch(settingsVisible, visible => {
  if (visible) void loadVoices();
  else previewPlayer.value?.pause();
});
watch(() => props.disabled, value => { if (value) previewPlayer.value?.pause(); });
watch(() => props.model?.modelId, () => { previewVoiceId.value = ""; });

onBeforeUnmount(() => {
  releasePreview();
  previewUrl.value = "";
});
</script>

<style scoped lang="scss">
.settingsButton {
  flex-shrink: 0;
  :deep(> span) { gap: 6px; }
}

.generationSettings {
  text-align: left;

  .settingsHeader {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 12px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;
  }

  .voiceInfo {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
    padding: 8px 10px;
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);
    .fieldLabel { flex: 0 0 60px; color: var(--el-text-color-secondary); font-size: 12px; }
    code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
  }

  .voiceSection {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 14px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--el-border-color-lighter);

    .voiceLibrary {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .voiceLibraryHeader {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .voiceList {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 168px;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .voiceItem {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 8px;
      border: 1px solid var(--el-border-color-lighter);
      border-radius: var(--el-border-radius-base);
      &.selected {
        border-color: var(--el-color-primary);
        background: var(--el-color-primary-light-9);
      }
      .voiceText {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        .voiceName { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
        code { overflow: hidden; color: var(--el-text-color-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
      }
      .voiceItemActions {
        display: flex;
        flex-shrink: 0;
        align-items: center;
        .el-button { margin: 0; padding: 0 4px; }
      }
    }
    .voiceHint {
      color: var(--el-text-color-placeholder);
      font-size: 11px;
      line-height: 16px;
    }
    .voicePlayer {
      width: 100%;
      height: 32px;
    }
  }

  .settingsFields {
    display: flex;
    flex-direction: column;
    gap: 14px;

    .settingField {
      display: flex;
      align-items: center;
      gap: 12px;

      .fieldLabel {
        flex: 0 0 60px;
        color: var(--el-text-color-secondary);
        font-size: 12px;
      }

      .el-segmented, .el-input {
        flex: 1;
        min-width: 0;
      }

      .el-segmented {
        --el-border-radius-base: 8px;
        --el-segmented-item-selected-bg-color: var(--el-fill-color-darker);
        --el-segmented-item-selected-color: var(--el-text-color-primary);

        :deep(.el-segmented__item) { min-width: 0; padding: 0 6px; }
        :deep(.el-segmented__item-label) { font-size: 12px; }
      }
    }
  }

  .settingsSummary {
    margin-top: 14px;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    line-height: 18px;
    text-align: right;
  }
}
</style>
