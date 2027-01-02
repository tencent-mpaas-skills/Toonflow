import type { Component } from "vue";
import type { BrowserFfmpegFactory } from "@toonflow/nodes-scaffold/nodeFfmpeg";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/values";

export interface ToolField {
  key: string;
  label: string;
  type: "number" | "text" | "textarea" | "select" | "color";
  value: string | number;
  min?: number;
  max?: number;
  step?: number;
  options?: { label: string; value: string }[];
  required?: boolean;
}

export interface ToolFormRule {
  field?: string;
  type?: string;
  title?: string;
  value?: unknown;
  options?: { label: string; value: unknown }[];
  props?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MediaTool {
  id: string;
  modelId?: string;
  additionalModelIds?: string[];
  label: string;
  icon?: Component;
  actionLabel?: string;
  editor?: Component;
  /** 工具面板固定使用的平台模型标识（多租户模式由编辑器按 modelId 查找）。 */
  toolModel?: { providerId: string; modelId: string };
  /** 工具面板顶部说明文字。 */
  description?: string;
  /** 按当前参数动态过滤参数表单规则（例如按模式隐藏字段、按容器过滤编码选项）。 */
  filterRules?: (rules: ToolFormRule[], values: Record<string, unknown>) => ToolFormRule[];
  /** 参数变化时自动修正联动参数（例如容器变化时同步合法编码）。 */
  normalizeValues?: (values: Record<string, unknown>) => Record<string, unknown>;
  /** 不填时直接列在“更多”菜单的第一层。 */
  group?: string;
  fields?: ToolField[];
  presets?: { label: string; values: Record<string, string | number> }[];
  accept?: string;
  multiple?: boolean;
  attachmentsRequired?: boolean;
  attachmentLabel?: string;
  extraInput?: Pick<MediaTool, "accept" | "multiple" | "attachmentLabel">;
  sourceMimeTypes?: string[];
  /** 是否需要当前节点的源素材；为 false 时可在空节点打开，且不把节点源素材传给工具。 */
  requiresSource?: boolean;
  outputs?: MediaToolOutput[];
  menuField?: string;
  menuPresets?: { label: string; values: Record<string, string | number> }[];
  /** 菜单中置灰显示，暂未实现的工具用 note 说明原因。 */
  disabled?: boolean;
  note?: string;
}

export interface MediaToolOutput {
  mimeType: string;
  label?: string;
}

export interface MediaToolResult extends MediaToolOutput {
  path: string;
  voiceId?: string;
}

export interface MediaProcessingContext {
  source: NodeMediaValue;
  reportProgress?: (completed: number, total: number) => void;
  reportOutputs?: (outputs: MediaToolOutput[]) => void;
  ffmpeg: () => Promise<BrowserFfmpegFactory>;
  values: Record<string, string | number>;
  attachments: string[];
  outputDirectory: string;
  signal: AbortSignal;
}
