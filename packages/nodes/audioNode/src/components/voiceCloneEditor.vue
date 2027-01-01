<template>
  <div class="voiceCloneEditor">
    <div class="sourceNote">
      <strong>参考音频</strong>
      <span>使用当前音频作为参考，建议 10 秒至 5 分钟，支持 MP3、M4A 或 WAV，不超过 20MB。</span>
    </div>
    <div class="field">
      <label>模型</label>
      <modelSelect
        modelType="tool"
        :empty="!models.length"
        :modelValue="selected ? modelKey : ''"
        :missing="!!modelKey && !selected && modelsLoaded"
        class="modelSelect"
        filterable
        :loading="modelsLoading"
        placeholder="选择复刻模型"
        aria-label="复刻模型"
        noDataText="暂无可用工具模型，请联系管理员配置模型路由与定价"
        placement="bottom-start"
        @update:modelValue="selectModel">
        <template #label="{ label }"><modelLabel :label="label" :providerId="selected?.providerId" :modelId="selected?.modelId" :tags="selected?.tags" :icon="selected?.icon" /></template>
        <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
          <el-option v-for="item in provider.models" :key="getNodeModelKey(item)" :label="item.label" :value="getNodeModelKey(item)">
            <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" :tags="item.tags" :icon="item.icon" />
          </el-option>
        </el-option-group>
      </modelSelect>
    </div>
    <div class="field">
      <label>试听文本 <em>必填</em></label>
      <el-input v-model="text" type="textarea" :rows="3" maxlength="1000" show-word-limit placeholder="输入用于生成试听音频的文本" />
    </div>
    <div class="fieldRow">
      <div class="field">
        <label>音色名称 <small>可选</small></label>
        <el-input v-model="voiceName" maxlength="120" placeholder="保存到音色素材时显示的名称，留空自动命名" />
      </div>
      <div class="field">
        <label>自定义音色 ID <small>可选</small></label>
        <el-input v-model="voiceId" placeholder="留空由平台生成" />
      </div>
    </div>
    <modelForm v-if="selected && selected.rules?.length" v-model="other" :rules="selected.rules" />
    <p v-if="error && modelsLoaded" class="errorText" role="alert">{{ error }}</p>
    <div class="priceRow">
      <span class="priceLabel">平台售价</span>
      <mediaPrice v-if="priceInput" :quote="mediaQuote" />
    </div>
    <p class="resultHint">复刻完成后会生成试听音频与音色 ID，并一起保存到音色素材，可在语音合成时选择并试听。</p>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch } from "vue";
import { ElInput, ElOption, ElOptionGroup } from "element-plus";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, type NodeMediaModel, type NodeMediaPriceRequest, useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import type { MediaTool, MediaToolAttachment } from "@toonflow/node-shared/mediaTools";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { groupNodeModels } from "@toonflow/node-shared/groupNodeModels";
import { getModelFormValues } from "@toonflow/node-shared/useModelForm";
import { useMediaPrice } from "@toonflow/node-shared/useMediaPrice";
import { showNodeError } from "@toonflow/node-shared/showNodeError";
import modelForm from "@toonflow/node-shared/modelForm";
import modelLabel from "@toonflow/node-shared/modelLabel";
import modelSelect from "@toonflow/node-shared/modelSelect";
import mediaPrice from "@toonflow/node-shared/mediaPrice";

const props = withDefaults(defineProps<{
  tool: MediaTool;
  source: NodeMediaValue;
  src: string;
  values: Record<string, string | number>;
  attachments?: MediaToolAttachment[];
}>(), { attachments: () => [] });
const emit = defineEmits<{ updateValues: [changes: Record<string, string | number>]; ready: [value: boolean] }>();
const voiceIdPattern = /^[A-Za-z][A-Za-z0-9_-]{6,254}[A-Za-z0-9]$/;
const getDirectory = inject<() => string>("workspaceDirectory", () => "");

function parseOther(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

const ai = useNodeAi({ onModelsChanged: () => { if (modelsLoaded.value) void loadModels(); } });
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const modelsLoaded = ref(false);
let modelsRequest: Promise<void> | undefined;

const modelKey = computed(() => String(props.values.model ?? ""));
const selected = shallowRef<NodeMediaModel>();
const modelGroups = computed(() => groupNodeModels(models.value));

const text = computed({
  get: () => String(props.values.text ?? ""),
  set: value => emit("updateValues", { text: value }),
});
const voiceName = computed({
  get: () => String(props.values.voiceName ?? ""),
  set: value => emit("updateValues", { voiceName: value }),
});
const voiceId = computed({
  get: () => String(props.values.voiceId ?? ""),
  set: value => emit("updateValues", { voiceId: value }),
});
const other = computed<Record<string, unknown>>({
  get: () => parseOther(props.values.other),
  set: value => emit("updateValues", { other: JSON.stringify(value ?? {}) }),
});
const requestOther = computed(() => Object.fromEntries(
  Object.entries(other.value).filter(([, value]) => value !== "" && value !== null && value !== undefined),
));

const error = computed(() => {
  if (!selected.value) return modelsLoaded.value ? "请选择可用的复刻模型" : "";
  if (!text.value.trim()) return "请填写试听文本";
  if (text.value.trim().length > 1000) return "试听文本不能超过 1000 个字符";
  const customVoice = voiceId.value.trim();
  if (customVoice && (!voiceIdPattern.test(customVoice) || customVoice.length < 8 || customVoice.length > 256)) {
    return "音色 ID 需为 8~256 位，英文字母开头，仅允许字母、数字、-、_，且末位不能为 - 或 _";
  }
  return "";
});
watch([selected, () => !error.value], ([choice, valid]) => emit("ready", !!choice && valid), { immediate: true });

const priceInput = computed<NodeMediaPriceRequest | undefined>(() => {
  const choice = selected.value;
  if (!choice) return;
  return {
    ...getNodeModelIdentity(choice),
    mediaType: "tool",
    directory: getDirectory(),
    outputDirectory: "assets/voiceClone",
    prompt: text.value.trim(),
    audios: [{ path: props.source.url, mimeType: props.source.mimeType }],
    ...(voiceId.value.trim() ? { voice: voiceId.value.trim() } : {}),
    ...(Object.keys(requestOther.value).length ? { other: requestOther.value } : {}),
  } as NodeMediaPriceRequest;
});
const mediaQuote = useMediaPrice(ai, "tool", () => priceInput.value, selected);

watch([models, modelKey], ([items, key]) => {
  let choice = findNodeModel(items, key);
  if (!choice && items.length) {
    choice = items[0];
    emit("updateValues", { model: getNodeModelKey(choice) });
  }
  selected.value = choice && choice.type === "tool" ? choice : undefined;
}, { immediate: true, flush: "sync" });

let previousModelKey = "";
watch(selected, choice => {
  if (!choice) { previousModelKey = ""; return; }
  const key = getNodeModelKey(choice);
  const current = parseOther(props.values.other);
  const base = previousModelKey && previousModelKey !== key ? {} : current;
  previousModelKey = key;
  const next = getModelFormValues(choice, base);
  if (JSON.stringify(next) !== JSON.stringify(current)) other.value = next;
}, { immediate: true, flush: "sync" });

function isVoiceCloneModel(item: NodeMediaModel) {
  return item.type === "tool" && /voice[-_ ]?clone|音色复刻|音色克隆|复刻声音/i.test(`${item.modelId} ${item.label}`);
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    models.value = items.filter(isVoiceCloneModel);
    modelsLoaded.value = true;
  }).catch(error => {
    modelsLoaded.value = true;
    showNodeError(error, "模型读取失败");
  }).finally(() => {
    modelsLoading.value = false;
    modelsRequest = undefined;
  });
  return modelsRequest;
}

function selectModel(value: string) {
  emit("updateValues", { model: value });
}

onMounted(() => { void loadModels(); });
</script>

<style scoped lang="scss">
.voiceCloneEditor {
  display: grid;
  gap: 12px;
  color: var(--el-text-color-primary);

  .sourceNote {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);
    font-size: 12px;
    line-height: 18px;
    strong { font-size: 13px; }
    span { color: var(--el-text-color-regular); }
  }

  .field {
    display: grid;
    gap: 5px;
    min-width: 0;
    label {
      color: var(--el-text-color-regular);
      font-size: 12px;
      em { margin-inline-start: 4px; color: var(--el-color-danger); font-style: normal; }
      small { margin-inline-start: 4px; color: var(--el-text-color-placeholder); }
    }
    .el-input-number { width: 100%; }
  }

  .modelSelect { width: 100%; }

  .fieldRow {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .errorText {
    margin: 0;
    color: var(--el-color-danger);
    font-size: 12px;
    line-height: 18px;
  }

  .priceRow {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 20px;
    .priceLabel { color: var(--el-text-color-regular); font-size: 12px; }
  }

  .resultHint {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 18px;
  }
}
</style>
