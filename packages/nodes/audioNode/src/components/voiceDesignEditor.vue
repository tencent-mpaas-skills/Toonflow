<template>
  <div class="voiceDesignEditor">
    <div class="sourceNote">
      <strong>音色设计</strong>
      <span>无需参考音频，用自然语言描述期望的音色，生成试听音频与新的音色 ID，并保存到音色素材。</span>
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
        placeholder="选择设计模型"
        aria-label="设计模型"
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
      <label>音色描述 <em>必填</em></label>
      <el-input v-model="prompt" type="textarea" :rows="3" placeholder="音色描述文本，如性别、年龄、音色特征、情绪、场景等（对应接口 prompt）" />
    </div>
    <div class="field">
      <label>试听文本 <em>必填</em></label>
      <el-input v-model="text" type="textarea" :rows="3" maxlength="500" show-word-limit placeholder="试听合成文本，最大 500 字符（接口 text 缺省不生成试听音频，本工具需要生成试听音频）" />
    </div>
    <div class="field">
      <label>音色名称 <small>可选</small></label>
      <el-input v-model="voiceName" placeholder="对应 voice_profile.name，同时作为音色素材名称，留空自动命名" />
    </div>
    <modelForm v-if="selected && visibleRules.length" v-model="other" :rules="visibleRules" />
    <p v-if="error && modelsLoaded" class="errorText" role="alert">{{ error }}</p>
    <div class="priceRow">
      <span class="priceLabel">平台售价</span>
      <mediaPrice v-if="priceInput" :quote="mediaQuote" />
    </div>
    <p class="resultHint">设计完成后会生成试听音频与音色 ID，并一起保存到音色素材，可在语音合成时选择并试听。</p>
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
  source?: NodeMediaValue;
  src?: string;
  values: Record<string, string | number>;
  attachments?: MediaToolAttachment[];
}>(), { source: undefined, src: "", attachments: () => [] });
const emit = defineEmits<{ updateValues: [changes: Record<string, string | number>]; ready: [value: boolean] }>();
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
const visibleRules = computed(() => (selected.value?.rules ?? []).filter(rule => rule.field !== "previewText" && rule.field !== "name"));

const prompt = computed({
  get: () => String(props.values.prompt ?? ""),
  set: value => emit("updateValues", { prompt: value }),
});
const text = computed({
  get: () => String(props.values.text ?? ""),
  set: value => emit("updateValues", { text: value }),
});
const voiceName = computed({
  get: () => String(props.values.voiceName ?? ""),
  set: value => emit("updateValues", { voiceName: value }),
});
const other = computed<Record<string, unknown>>({
  get: () => parseOther(props.values.other),
  set: value => emit("updateValues", { other: JSON.stringify(value ?? {}) }),
});
const requestOther = computed(() => Object.fromEntries(
  Object.entries(other.value).filter(([, value]) => value !== "" && value !== null && value !== undefined),
));

const error = computed(() => {
  if (!selected.value) return modelsLoaded.value ? "请选择可用的设计模型" : "";
  if (!prompt.value.trim()) return "请填写音色描述";
  if (!text.value.trim()) return "请填写试听文本（接口 text 缺省时不生成试听音频，无法生成试听结果）";
  if (text.value.trim().length > 500) return "试听文本不能超过 500 个字符";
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
    outputDirectory: "assets/voiceDesign",
    prompt: prompt.value.trim(),
    other: {
      ...requestOther.value,
      previewText: text.value.trim(),
      ...(voiceName.value.trim() ? { name: voiceName.value.trim() } : {}),
    },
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

function isVoiceDesignModel(item: NodeMediaModel) {
  return item.type === "tool" && /voice[-_ ]?design|音色设计|设计声音/i.test(`${item.modelId} ${item.label}`);
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    models.value = items.filter(isVoiceDesignModel);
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
.voiceDesignEditor {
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
