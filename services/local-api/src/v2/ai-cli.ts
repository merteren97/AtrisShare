import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname } from "node:path";

export type CliProviderId = "agy" | "codex" | "opencode";

export interface InvokeAiCliOptions {
  provider: string;
  model?: string | null | undefined;
  prompt: string;
  images?: string[];
  cwd?: string | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export type InvokeAiCliResult =
  | { ok: true; text: string; provider: CliProviderId; model: string | null }
  | { ok: false; reason: string };

const MODEL_SLUG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
const PROVIDER_ORDER: readonly CliProviderId[] = ["agy", "codex", "opencode"];
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 90_000;

export async function detectLocalAiClis(): Promise<string[]> {
  const candidates: readonly CliProviderId[] = PROVIDER_ORDER;
  const finder = process.platform === "win32" ? "where" : "which";
  const found: string[] = [];
  await Promise.all(candidates.map(bin => new Promise<void>(resolve => {
    let child;
    try {
      child = spawn(finder, [bin], { windowsHide: true, stdio: "ignore" });
    } catch {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      resolve();
    }, 2_000);
    child.on("error", () => { clearTimeout(timer); resolve(); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0) found.push(bin);
      resolve();
    });
  })));
  return found.sort();
}

export function sanitizeModelSlug(model?: string | null): string | null {
  if (typeof model !== "string") return null;
  const trimmed = model.trim();
  if (!trimmed || !MODEL_SLUG_RE.test(trimmed)) return null;
  return trimmed;
}

export function extractJsonObject(text: string): unknown | null {
  if (!text || typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. Try fenced code blocks (prefer ```json, fall back to any ``` fence)
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(trimmed)) !== null) {
    const candidate = match[1]?.trim();
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // continue searching
    }
  }

  // 2. Try parsing the whole trimmed text directly
  if (trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      // fall through to balanced scan
    }
  }

  // 3. Scan for the first balanced { ... } object respecting JSON strings/escapes
  let start = -1;
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      if (start !== -1) inString = true;
      continue;
    }
    if (ch === "{") {
      if (start === -1) start = i;
      depth++;
    } else if (ch === "}") {
      if (start !== -1) {
        depth--;
        if (depth === 0) {
          const slice = trimmed.slice(start, i + 1);
          try {
            const parsed: unknown = JSON.parse(slice);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              return parsed;
            }
          } catch {
            // reset and try later brace
          }
          start = -1;
        }
      }
    }
  }

  return null;
}

export function resolveEffectiveCliProvider(
  requestedProvider: string,
  detectedClis: string[]
): CliProviderId | null {
  if (requestedProvider === "local") return null;
  if (requestedProvider === "auto") {
    for (const candidate of PROVIDER_ORDER) {
      if (detectedClis.includes(candidate)) return candidate;
    }
    return null;
  }
  if ((PROVIDER_ORDER as readonly string[]).includes(requestedProvider)) {
    const id = requestedProvider as CliProviderId;
    return detectedClis.includes(id) ? id : null;
  }
  return null;
}

function buildSpawnCommand(bin: CliProviderId, args: string[]): { command: string; commandArgs: string[] } {
  if (process.platform === "win32") {
    const cmdLine = [bin, ...args].join(" ");
    return { command: "cmd.exe", commandArgs: ["/d", "/s", "/c", cmdLine] };
  }
  return { command: bin, commandArgs: args };
}

function buildProviderArgs(provider: CliProviderId, model: string | null): string[] {
  const modelArgs = model ? ["--model", model] : [];
  switch (provider) {
    case "agy":
      return [
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--mode", "plan",
        "--sandbox",
        "--disable-slash-commands",
        "--print-timeout", "3m",
        ...modelArgs
      ];
    case "codex":
      return [
        "exec",
        "--json",
        "--ephemeral",
        "--sandbox", "read-only",
        "--ignore-user-config",
        "--skip-git-repo-check",
        ...modelArgs,
        "-"
      ];
    case "opencode":
      return ["run", ...modelArgs];
  }
}

export async function invokeAiCli(options: InvokeAiCliOptions): Promise<InvokeAiCliResult> {
  if (options.provider === "local" || process.env.ATRIS_V2_DISABLE_CLI === "1") {
    return { ok: false, reason: "local_mode" };
  }
  if (options.signal?.aborted) {
    return { ok: false, reason: "aborted" };
  }

  const detected = await detectLocalAiClis();
  const provider = resolveEffectiveCliProvider(options.provider, detected);
  if (!provider) {
    return { ok: false, reason: "provider_unavailable" };
  }

  const model = sanitizeModelSlug(options.model);
  const args = buildProviderArgs(provider, model);
  for (const file of options.images ?? []) {
    if (!/^scene-\d+\.jpg$/.test(file)) throw new Error("invalid_frame");
    if (provider === "codex") args.splice(args.length-1,0,"--image",file);
    if (provider === "opencode") args.push("--file",file);
  }
  const { command, commandArgs } = buildSpawnCommand(provider, args);
  const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_TIMEOUT_MS;

  const stdinPayload = provider === "agy"
    ? `${JSON.stringify({ event: "user", message: { content: options.prompt } })}\n`
    : options.prompt;

  return new Promise<InvokeAiCliResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, commandArgs, {
        cwd: options.cwd || process.cwd(),
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"]
      });
    } catch (err) {
      resolve({ ok: false, reason: err instanceof Error ? err.message : "spawn_failed" });
      return;
    }

    let settled = false;
    let totalBytes = 0;
    let stdoutText = "";
    let lineBuffer = "";
    let parsedText: string | null = null;
    let blockedTool = false;

    const finish = (result: InvokeAiCliResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const killChild = () => {
      try { child.kill(); } catch { /* ignore */ }
    };

    const onAbort = () => {
      killChild();
      finish({ ok: false, reason: "aborted" });
    };

    const timer = setTimeout(() => {
      killChild();
      finish({ ok: false, reason: "timeout" });
    }, timeoutMs);

    options.signal?.addEventListener("abort", onAbort, { once: true });

    const processNdjsonLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith("{")) return;
      let item: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(line);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        item = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      if (provider === "agy") {
        if (item.step_type === "tool") {
          blockedTool = true;
          killChild();
          finish({ ok: false, reason: "tool_step_disallowed" });
          return;
        }
        if (item.event === "result") {
          const resultObj = item.result && typeof item.result === "object"
            ? (item.result as Record<string, unknown>)
            : null;
          if (item.status === "SUCCESS" || resultObj?.status === "SUCCESS") {
            const response = typeof resultObj?.response === "string"
              ? resultObj.response
              : (typeof item.response === "string" ? item.response : null);
            if (response && response.trim().length > 0) {
              parsedText = response.trim();
            }
          }
        }
      } else if (provider === "codex") {
        if (item.type === "item.completed") {
          const inner = item.item && typeof item.item === "object"
            ? (item.item as Record<string, unknown>)
            : null;
          if (inner?.type === "agent_message" && typeof inner.text === "string" && inner.text.trim().length > 0) {
            parsedText = inner.text.trim();
          }
        }
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (settled || totalBytes >= MAX_OUTPUT_BYTES) return;
      const remaining = MAX_OUTPUT_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      totalBytes += slice.length;
      const textChunk = slice.toString("utf8");
      if (provider === "opencode") {
        stdoutText += textChunk;
      } else {
        lineBuffer += textChunk;
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() ?? "";
        for (const line of lines) {
          processNdjsonLine(line);
          if (settled) return;
        }
      }
    });

    child.on("error", (err) => {
      finish({ ok: false, reason: err instanceof Error ? err.message : "process_error" });
    });

    child.on("close", (code) => {
      if (settled) return;
      if (blockedTool) {
        finish({ ok: false, reason: "tool_step_disallowed" });
        return;
      }
      if (provider !== "opencode" && lineBuffer.trim().length > 0) {
        processNdjsonLine(lineBuffer);
        if (settled) return;
      }
      const finalText = provider === "opencode" ? stdoutText.trim() : (parsedText ?? "");
      if (finalText.length > 0) {
        finish({ ok: true, text: finalText, provider, model });
        return;
      }
      finish({ ok: false, reason: code === 0 ? "empty_response" : `exit_${code ?? -1}` });
    });

    try {
      child.stdin?.on("error", () => { /* ignore EPIPE if process exits early */ });
      child.stdin?.write(stdinPayload, "utf8");
      child.stdin?.end();
    } catch {
      // process may close early; close handler will resolve
    }
  });
}

export interface InvokeAiCliImageOptions {
  provider: string;
  model?: string | null | undefined;
  prompt: string;
  outputPath: string;
  referenceImagePath?: string | null | undefined;
  cwd: string;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export type InvokeAiCliImageResult =
  | { ok: true; filePath: string; provider: CliProviderId }
  | { ok: false; reason: string };

const MIN_IMAGE_BYTES = 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_PATH_EXT_RE = /((?:[A-Za-z]:[\\/]|\/)[^\r\n"'`<>|*?\t]+?\.(?:png|jpe?g|webp))/gi;

function isValidGeneratedImage(filePath: string): boolean {
  try {
    if (!existsSync(filePath)) return false;
    const st = statSync(filePath);
    return st.isFile() && st.size > MIN_IMAGE_BYTES && st.size <= MAX_IMAGE_BYTES;
  } catch {
    return false;
  }
}

export async function invokeAiCliImage(options: InvokeAiCliImageOptions): Promise<InvokeAiCliImageResult> {
  if (options.provider === "local" || process.env.ATRIS_V2_DISABLE_CLI === "1") {
    return { ok: false, reason: "local_mode" };
  }
  if (options.signal?.aborted) {
    return { ok: false, reason: "aborted" };
  }

  const detected = await detectLocalAiClis();
  const provider = resolveEffectiveCliProvider(options.provider, detected);
  if (provider !== "agy") {
    return { ok: false, reason: "image_gen_unsupported" };
  }

  const model = sanitizeModelSlug(options.model);
  const outDir = dirname(options.outputPath);
  const args = [
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--mode", "auto",
    "--disable-slash-commands",
    "--print-timeout", "3m",
    ...(outDir ? ["--add-dir", outDir] : []),
    ...(model ? ["--model", model] : [])
  ];
  const { command, commandArgs } = buildSpawnCommand("agy", args);
  const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0
    ? options.timeoutMs
    : 180_000;

  const refInstruction = options.referenceImagePath && existsSync(options.referenceImagePath)
    ? `Reference gameplay frame (use as visual inspiration/base): ${options.referenceImagePath}`
    : "";

  const fullPrompt = [
    "Invoke your image-generator subagent to generate a bold, clickable YouTube thumbnail image.",
    options.prompt,
    refInstruction,
    `Save or copy the generated image file (PNG or JPG) to this exact path: ${options.outputPath}`,
    `Reply ONLY with JSON: { "path": "<absolute path to generated image>" }`
  ].filter(Boolean).join("\n\n");

  const stdinPayload = `${JSON.stringify({ event: "user", message: { content: fullPrompt } })}\n`;

  return new Promise<InvokeAiCliImageResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, commandArgs, {
        cwd: options.cwd || process.cwd(),
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"]
      });
    } catch (err) {
      resolve({ ok: false, reason: err instanceof Error ? err.message : "spawn_failed" });
      return;
    }

    let settled = false;
    let totalBytes = 0;
    let lineBuffer = "";
    let parsedText: string | null = null;

    const finish = (result: InvokeAiCliImageResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const killChild = () => {
      try { child.kill(); } catch { /* ignore */ }
    };

    const onAbort = () => {
      killChild();
      finish({ ok: false, reason: "aborted" });
    };

    const timer = setTimeout(() => {
      killChild();
      finish({ ok: false, reason: "timeout" });
    }, timeoutMs);

    options.signal?.addEventListener("abort", onAbort, { once: true });

    const processNdjsonLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith("{")) return;
      let item: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(line);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        item = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      if (item.event === "result") {
        const resultObj = item.result && typeof item.result === "object"
          ? (item.result as Record<string, unknown>)
          : null;
        if (item.status === "SUCCESS" || resultObj?.status === "SUCCESS") {
          const response = typeof resultObj?.response === "string"
            ? resultObj.response
            : (typeof item.response === "string" ? item.response : null);
          if (response && response.trim().length > 0) {
            parsedText = response.trim();
          }
        }
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (settled || totalBytes >= MAX_OUTPUT_BYTES) return;
      const remaining = MAX_OUTPUT_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      totalBytes += slice.length;
      lineBuffer += slice.toString("utf8");
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? "";
      for (const line of lines) {
        processNdjsonLine(line);
      }
    });

    child.on("error", (err) => {
      finish({ ok: false, reason: err instanceof Error ? err.message : "process_error" });
    });

    child.on("close", () => {
      if (settled) return;
      if (lineBuffer.trim().length > 0) {
        processNdjsonLine(lineBuffer);
      }

      if (isValidGeneratedImage(options.outputPath)) {
        finish({ ok: true, filePath: options.outputPath, provider: "agy" });
        return;
      }

      if (parsedText) {
        const normalizeCandidatePath = (raw: string): string => {
          let cleaned = raw.trim();
          if (/^file:\/\/\//i.test(cleaned)) {
            cleaned = cleaned.replace(/^file:\/\/\//i, "");
            if (!/^[A-Za-z]:/.test(cleaned) && !cleaned.startsWith("/")) {
              cleaned = `/${cleaned}`;
            }
          }
          try {
            cleaned = decodeURIComponent(cleaned);
          } catch {
            // keep as-is
          }
          return cleaned;
        };
        const json = extractJsonObject(parsedText);
        if (json && typeof json === "object" && !Array.isArray(json)) {
          const p = (json as Record<string, unknown>).path;
          if (typeof p === "string") {
            const candidate = normalizeCandidatePath(p);
            if (isValidGeneratedImage(candidate)) {
              finish({ ok: true, filePath: candidate, provider: "agy" });
              return;
            }
          }
        }
        IMAGE_PATH_EXT_RE.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = IMAGE_PATH_EXT_RE.exec(parsedText)) !== null) {
          const candidate = normalizeCandidatePath(match[1] ?? "");
          if (candidate && isValidGeneratedImage(candidate)) {
            finish({ ok: true, filePath: candidate, provider: "agy" });
            return;
          }
        }
      }

      finish({ ok: false, reason: "image_not_generated" });
    });

    try {
      child.stdin?.on("error", () => { /* ignore EPIPE */ });
      child.stdin?.write(stdinPayload, "utf8");
      child.stdin?.end();
    } catch {
      // close handler will resolve
    }
  });
}
