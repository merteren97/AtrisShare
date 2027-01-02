import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { V2Store } from "./store.js";

const upload = z.object({
  name: z.string().trim().min(1).max(200).regex(/^[^\\/\x00-\x1f]+\.(wav|mp3|ogg|m4a|flac|aac|opus)$/i),
  data: z.string().min(8).max(16*1024*1024).regex(/^[a-zA-Z0-9+/]+={0,2}$/)
}).strict();

export function resolveSound(store: V2Store, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !store.listSounds().some(entry => entry.id === id)) {
    throw new WorkspaceError(404, "sound_not_found");
  }
  return join(store.getDataDirectory(), "sound-library", id + ".wav");
}

export async function importSound(store: V2Store, ffmpeg: string, body: unknown) {
  const { name, data } = upload.parse(body);
  const id = randomUUID();
  const folder = join(store.getDataDirectory(), "sound-library");
  await mkdir(folder, { recursive: true });
  const path = join(folder, id + ".wav");
  try {
    // Decode only the supplied bytes. Playlists cannot open files or network streams.
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(ffmpeg, ["-nostdin", "-v", "error", "-protocol_whitelist", "pipe",
        "-i", "pipe:0", "-map", "0:a:0", "-t", "15", "-vn", "-ar", "48000", "-ac", "2",
        "-c:a", "pcm_s16le", "-n", path], { windowsHide: true, timeout: 30000, stdio: ["pipe", "ignore", "ignore"] });
      proc.on("error", () => reject(new WorkspaceError(503, "ffmpeg_not_installed")));
      proc.stdin.on("error", () => {}); // Decoder can exit early at the duration limit.
      proc.on("close", code => code === 0 ? resolve() : reject(new WorkspaceError(400, "invalid_audio")));
      proc.stdin.end(Buffer.from(data,"base64"));
    });
    store.addSound(id, name);
    return { id, name };
  } catch (error) {
    await unlink(path).catch(() => undefined);
    throw error;
  }
}

export async function removeSound(store: V2Store, id: string) {
  const file = resolveSound(store,id);
  await unlink(file).catch((e: NodeJS.ErrnoException) => { if (e.code !== "ENOENT") throw e; });
  store.removeSound(id);
}
