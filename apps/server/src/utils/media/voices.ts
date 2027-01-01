import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink } from "@toonflow/file";
import { basename, dirname } from "node:path";
import { resolveWorkspacePath, writeProjectFile } from "@/utils/workspace/files";

export const audioVoiceIndexPath = "voices/index.json";
const audioVoiceAudioDirectory = "voices/audio";

export type AudioVoiceSource = "clone" | "design" | "tts";

export interface AudioVoiceEntry {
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

function isAudioVoice(value: unknown): value is AudioVoiceEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string" && typeof item.name === "string" && typeof item.voiceId === "string"
    && typeof item.demoPath === "string" && typeof item.mimeType === "string"
    && (item.source === "clone" || item.source === "design" || item.source === "tts") && typeof item.createdAt === "string";
}

function audioVoiceExtension(mimeType: string) {
  return audioVoiceExtensions[mimeType.split(";")[0]!.trim().toLowerCase()] ?? "mp3";
}

function defaultVoiceName(prefix: string) {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${prefix} ${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function cleanVoiceName(value: unknown, fallback: string) {
  const name = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : "";
  return name || fallback;
}

/** 根据参考音频路径生成音色名称；自动生成的文件名（日期编号/UUID/audio 前缀）改用时间名称。 */
export function voiceNameFromPath(path?: string) {
  const base = path ? basename(path).replace(/\.[^.]+$/, "").trim() : "";
  if (base && base.length <= 80 && !/^[0-9a-f-]{16,}$/i.test(base) && !/^(audio|voiceClone|source)([0-9a-f-]+)?$/i.test(base)
    && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(base)) return base;
  return defaultVoiceName("合成音色");
}

async function readVoiceEntries(root: string): Promise<AudioVoiceEntry[]> {
  try {
    const target = await resolveWorkspacePath(root, audioVoiceIndexPath);
    const parsed = JSON.parse((await readFile(target.path)).toString("utf8")) as { voices?: unknown };
    return Array.isArray(parsed?.voices) ? parsed.voices.filter(isAudioVoice) : [];
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT" || error instanceof SyntaxError) return [];
    throw error;
  }
}

const writeQueues = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  writeQueues.set(key, next);
  return next.finally(() => { if (writeQueues.get(key) === next) writeQueues.delete(key); });
}

/** 把语音合成时由参考音频复刻出的音色（音色 ID + 试听音频）保存到项目音色素材 voices/ 目录。 */
export async function saveTtsVoice(root: string, input: {
  voiceId: string;
  name?: string;
  bytes: Uint8Array;
  mimeType: string;
  ownerUserId?: string;
}): Promise<AudioVoiceEntry | undefined> {
  const voiceId = input.voiceId.trim();
  if (!voiceId || voiceId.length > 256) return undefined;
  if (!input.bytes?.byteLength) return undefined;
  const mimeType = input.mimeType.split(";")[0]!.trim().toLowerCase() || "audio/mpeg";
  return serialize(root, async () => {
    const id = randomUUID();
    const demoPath = `${audioVoiceAudioDirectory}/${id}.${audioVoiceExtension(mimeType)}`;
    const target = await resolveWorkspacePath(root, demoPath, true);
    await mkdir(dirname(target.path), { recursive: true });
    await writeProjectFile(target.path, input.bytes, false, input.ownerUserId);
    const voices = await readVoiceEntries(root);
    const now = new Date().toISOString();
    const existingIndex = voices.findIndex(item => item.voiceId === voiceId);
    const previousDemoPath = existingIndex >= 0 ? voices[existingIndex]!.demoPath : undefined;
    let entry: AudioVoiceEntry;
    if (existingIndex >= 0) {
      const previous = voices[existingIndex]!;
      entry = {
        ...previous,
        name: input.name?.trim() ? cleanVoiceName(input.name, previous.name) : previous.name,
        demoPath, mimeType, source: "tts", updatedAt: now,
      };
      voices[existingIndex] = entry;
    } else {
      entry = {
        id,
        name: cleanVoiceName(input.name, defaultVoiceName("合成音色")),
        voiceId, demoPath, mimeType, source: "tts", createdAt: now,
      };
      voices.unshift(entry);
    }
    const indexTarget = await resolveWorkspacePath(root, audioVoiceIndexPath, true);
    await mkdir(dirname(indexTarget.path), { recursive: true });
    await writeProjectFile(indexTarget.path, `${JSON.stringify({ voices }, null, 2)}\n`, false, input.ownerUserId);
    if (previousDemoPath && previousDemoPath !== demoPath) {
      const previous = await resolveWorkspacePath(root, previousDemoPath).catch(() => undefined);
      if (previous) await unlink(previous.path).catch(() => {});
    }
    return entry;
  });
}
