<template>
  <div class="wandToolEditor">
    <div class="sourceNote">
      <strong>{{ tool.label }}</strong>
      <span>{{ tool.description }}</span>
    </div>
    <modelForm v-if="selected && visibleRules.length" v-model="other" :rules="visibleRules" />
    <p v-if="error && modelsLoaded" class="errorText" role="alert">{{ error }}</p>
    <div class="priceRow">
      <span class="priceLabel">平台售价</span>
      <mediaPrice v-if="priceInput" :quote="mediaQuote" />
    </div>
    <p class="resultHint">输入素材通过画布选择；处理为异步任务，完成后生成新的对应节点，原素材保留，结果由平台自动下载保存。</p>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch } from "vue";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, type NodeMediaModel, type NodeMediaPriceRequest, useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import type { MediaTool, MediaToolAttachment, ToolFormRule } from "../mediaTools";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { getModelFormValues } from "../useModelForm";
import { useMediaPrice } from "../useMediaPrice";
import { showNodeError } from "../showNodeError";
import modelForm from "./modelForm.vue";
import mediaPrice from "./mediaPrice.vue";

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

const selected = shallowRef<NodeMediaModel>();
const other = computed<Record<string, unknown>>({
  get: () => parseOther(props.values.other),
  set: value => {
    const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const next = props.tool.normalizeValues ? props.tool.normalizeValues({ ...raw }) : raw;
    emit("updateValues", { other: JSON.stringify(next ?? {}) });
  },
});
const requestOther = computed(() => Object.fromEntries(
  Object.entries(other.value).filter(([, value]) => value !== "" && value !== null && value !== undefined),
));
const visibleRules = computed<ToolFormRule[]>(() => {
  const rules = (selected.value?.rules ?? []) as ToolFormRule[];
  return props.tool.filterRules ? props.tool.filterRules(rules, { ...other.value }) : rules;
});

const error = computed(() => {
  if (!props.tool.toolModel) return "工具模型配置缺失";
  if (!selected.value) return modelsLoaded.value ? `暂无可用的 ${props.tool.label} 模型，请联系管理员在模型路由中启用` : "";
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
    outputDirectory: `assets/${props.tool.id}`,
    prompt: props.tool.label,
    ...(Object.keys(requestOther.value).length ? { other: requestOther.value } : {}),
  } as NodeMediaPriceRequest;
});
const mediaQuote = useMediaPrice(ai, "tool", () => priceInput.value, selected);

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

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    const modelId = props.tool.toolModel?.modelId ?? "";
    const matches = items.filter(item => item.type === "tool" && item.modelId === modelId);
    models.value = matches;
    const choice = matches[0];
    if (choice) {
      selected.value = choice;
      if (props.values.model !== getNodeModelKey(choice)) emit("updateValues", { model: getNodeModelKey(choice) });
    } else {
      selected.value = undefined;
    }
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

onMounted(() => { void loadModels(); });
</script>

<style scoped lang="scss">
.wandToolEditor {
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
