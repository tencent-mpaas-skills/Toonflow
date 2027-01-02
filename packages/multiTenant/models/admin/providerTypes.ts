import type { MediaProviderModel } from "@toonflow/provider-web/types";
import type { ModelProvider } from "../config";

export type ProviderKind = ModelProvider["kind"];
export type ProviderPreset = {
  id: string;
  name: string;
  description: string;
  updateTime: number;
};
export type ProviderConfiguration = {
  kind: ProviderKind;
  id: string;
  label: string;
  source?: string;
  config: Record<string, unknown>;
};
export type ProviderDescription = ProviderConfiguration & {
  models: MediaProviderModel[];
  rules?: Record<string, unknown>[];
  version?: string;
  icon?: string;
  readme?: string;
};
export type ProviderInspection = {
  kind: ProviderKind;
  source: string;
  config: Record<string, unknown>;
  models?: MediaProviderModel[];
};
export type ProviderTextModel = {
  id: string;
  label: string;
  contextWindow?: number;
  maxOutputTokens?: number;
};
export type ProviderModelConnection = {
  apiUrl: string;
  protocol: string;
  apiKey?: string;
  headers?: Record<string, string>;
};
