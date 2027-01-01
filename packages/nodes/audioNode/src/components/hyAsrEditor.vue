<template>
  <div class="hyAsrEditor">
    <div class="sourceNote">
      <strong>WAND Hy ASR 3.0</strong>
      <span>同步语音识别，支持中文普通话、英语及粤语、东北话、河南话、陕西话、成都话等方言，识别结果会生成新的文本节点。</span>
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
        placeholder="选择语音识别模型"
        aria-label="语音识别模型"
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
    <p v-if="error && modelsLoaded" class="errorText" role="alert">{{ error }}</p>
    <div class="priceRow">
      <span class="priceLabel">平台售价</span>
      <mediaPrice v-if="priceInput" :quote="mediaQuote" />
    </div>
    <p class="resultHint">支持 pcm、wav、mp3、silk、speex、m4a、aac、amr 格式；单次音频最长 60 秒，Base64 后不能超过 3 MB。识别完成后原音频保留。</p>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch } from "vue";
import { ElOption, ElOptionGroup } from "element-plus";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, type NodeMediaModel, type NodeMediaPriceRequest, useNodeAi } from "@toonflow/nodes-scaffold/nodeAi";
import type { MediaTool, MediaToolAttachment } from "@toonflow/node-shared/mediaTools";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/runtime";
import { groupNodeModels } from "@toonflow/node-shared/groupNodeModels";
import { useMediaPrice } from "@toonflow/node-shared/useMediaPrice";
import { showNodeError } from "@toonflow/node-shared/showNodeError";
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

const ai = useNodeAi({ onModelsChanged: () => { if (modelsLoaded.value) void loadModels(); } });
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const modelsLoaded = ref(false);
let modelsRequest: Promise<void> | undefined;

const modelKey = computed(() => String(props.values.model ?? ""));
const selected = shallowRef<NodeMediaModel>();
const modelGroups = computed(() => groupNodeModels(models.value));

const error = computed(() => {
  if (!selected.value) return modelsLoaded.value ? "请选择可用的语音识别模型" : "";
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
    outputDirectory: "assets/hyAsr",
    prompt: "WAND Hy ASR 3.0",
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

function isHyAsrModel(item: NodeMediaModel) {
  return item.type === "tool" && /hy[-_ ]?asr|WAND Hy ASR|Hy ASR/i.test(`${item.modelId} ${item.label}`);
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    models.value = items.filter(isHyAsrModel);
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
.hyAsrEditor {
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
