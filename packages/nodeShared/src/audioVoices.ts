import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";

export const audioVoiceDirectory = "voices";
export const audioVoiceIndexPath = "voices/index.json";
export const audioVoiceAudioDirectory = "voices/audio";

export type AudioVoiceSource = "clone" | "design" | "tts";

export interface AudioVoice {
  id: string;
  name: string;
  voiceId: string;
  demoPath: string;
  mimeType: string;
  source: AudioVoiceSource;
  createdAt: string;
  updatedAt?: string;
}

const audioVoiceExtensions: Record<string, string> = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/ogg": "ogg", "audio/flac": "flac",
  "audio/aac": "aac", "audio/webm": "webm", "audio/opus": "opus",
};

function isAudioVoice(value: unknown): value is AudioVoice {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.name === "string" && typeof item.voiceId === "string"
    && typeof item.demoPath === "string" && typeof item.mimeType === "string"
    && (item.source === "clone" || item.source === "design" || item.source === "tts") && typeof item.createdAt === "string";
}

export function audioVoiceExtension(mimeType: string) {
  return audioVoiceExtensions[mimeType.split(";")[0]!.trim().toLowerCase()] ?? "mp3";
}

export function defaultAudioVoiceName(prefix = "音色") {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${prefix} ${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function cleanAudioVoiceName(value: unknown, fallback: string) {
  const name = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : "";
  return name || fallback;
}

function isMissingVoiceIndex(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const response = (error as { response?: { status?: unknown; data?: unknown } }).response;
  if (response?.status === 404) return true;
  return (response?.data as { data?: { code?: unknown } } | undefined)?.data?.code === "ENOENT";
}

export async function readAudioVoices(workspace: WorkspaceFiles): Promise<AudioVoice[]> {
  try {
    const value = await workspace.readJson<{ voices?: unknown }>(audioVoiceIndexPath);
    return Array.isArray(value?.voices) ? value.voices.filter(isAudioVoice) : [];
  } catch (error) {
    if (isMissingVoiceIndex(error)) return [];
    throw error;
  }
}

export async function saveAudioVoice(workspace: WorkspaceFiles, input: {
  voiceId: string;
  name?: string;
  source: AudioVoiceSource;
  audioBytes: ArrayBuffer | Uint8Array;
  mimeType: string;
}): Promise<AudioVoice> {
  const voiceId = input.voiceId.trim();
  if (!voiceId || voiceId.length > 256) throw new Error("音色 ID 无效");
  const mimeType = input.mimeType.split(";")[0]!.trim().toLowerCase() || "audio/mpeg";
  const id = crypto.randomUUID();
  const demoPath = `${audioVoiceAudioDirectory}/${id}.${audioVoiceExtension(mimeType)}`;
  const bytes = input.audioBytes;
  if (!bytes || !bytes.byteLength) throw new Error("试听音频为空");
  await workspace.write(demoPath, bytes instanceof Uint8Array ? bytes.slice().buffer : bytes, true);
  const voices = await readAudioVoices(workspace);
  const now = new Date().toISOString();
  const existingIndex = voices.findIndex(item => item.voiceId === voiceId);
  const previousDemoPath = existingIndex >= 0 ? voices[existingIndex]!.demoPath : undefined;
  let entry: AudioVoice;
  if (existingIndex >= 0) {
    const previous = voices[existingIndex]!;
    entry = {
      ...previous,
      name: input.name?.trim() ? cleanAudioVoiceName(input.name, previous.name) : previous.name,
      demoPath, mimeType, source: input.source, updatedAt: now,
    };
    voices[existingIndex] = entry;
  } else {
    entry = {
      id,
      name: cleanAudioVoiceName(input.name, defaultAudioVoiceName(input.source === "clone" ? "复刻音色" : input.source === "design" ? "设计音色" : "合成音色")),
      voiceId, demoPath, mimeType, source: input.source, createdAt: now,
    };
    voices.unshift(entry);
  }
  await workspace.writeJson(audioVoiceIndexPath, { voices });
  if (previousDemoPath && previousDemoPath !== demoPath) {
    await workspace.remove(previousDemoPath).catch(() => {});
  }
  return entry;
}
