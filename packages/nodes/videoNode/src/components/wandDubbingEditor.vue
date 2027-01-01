<template>
  <div class="wandDubbingEditor">
    <div class="sourceNote">
      <strong>WAND AI 配音</strong>
      <span>识别并翻译视频字幕与语音内容，以目标语言重新生成配音及字幕，输出翻译后的视频。</span>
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
        placeholder="选择配音模型"
        aria-label="配音模型"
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
    <modelForm v-if="selected && visibleRules.length" v-model="other" :rules="visibleRules" />
    <p v-if="error && modelsLoaded" class="errorText" role="alert">{{ error }}</p>
    <div class="priceRow">
      <span class="priceLabel">平台售价</span>
      <mediaPrice v-if="priceInput" :quote="mediaQuote" />
    </div>
    <p class="resultHint">输入视频支持 mp4、mov、m4v 格式，单个视频不超过 75 MB（Base64 上传）。配音为异步任务，完成后会生成翻译配音后的新视频节点，原视频会保留。</p>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch } from "vue";
import { ElOption, ElOptionGroup } from "element-plus";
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
const visibleRules = computed(() => selected.value?.rules ?? []);

const other = computed<Record<string, unknown>>({
  get: () => parseOther(props.values.other),
  set: value => emit("updateValues", { other: JSON.stringify(value ?? {}) }),
});
const requestOther = computed(() => Object.fromEntries(
  Object.entries(other.value).filter(([, value]) => value !== "" && value !== null && value !== undefined),
));

const error = computed(() => {
  if (!selected.value) return modelsLoaded.value ? "请选择可用的配音模型" : "";
  if (!String(other.value.srcLanguage ?? "").trim()) return "请选择源语言";
  if (!String(other.value.dstLanguage ?? "").trim()) return "请选择目标语言";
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
    outputDirectory: "assets/wandDubbing",
    prompt: "WAND AI 配音",
    other: requestOther.value,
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

function isWandDubbingModel(item: NodeMediaModel) {
  return item.type === "tool" && /wand[-_ ]?dubbing|WAND AI 配音/i.test(`${item.modelId} ${item.label}`);
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    models.value = items.filter(isWandDubbingModel);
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
.wandDubbingEditor {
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
    }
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
