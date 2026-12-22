import { join, resolve } from "node:path"
import { type EngineSessionRef, activityHookAdapters } from "@sma1lboy/rove-core/engine/hooks/hook-adapter.ts"
import type { EngineActivityDetail } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { isEngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { getPersistedString, setPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"

const STDIN_READ_TIMEOUT_MS = 500

export async function readTextWithTimeout(
  read: () => Promise<string>,
  timeoutMs: number = STDIN_READ_TIMEOUT_MS,
): Promise<string> {
  let raceTimer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read(),
      new Promise<string>((resolve) => {
        raceTimer = setTimeout(() => resolve(""), timeoutMs)
      }),
    ])
  } finally {
    if (raceTimer !== undefined) clearTimeout(raceTimer)
  }
}

export async function readStdinText(isComplete?: (text: string) => boolean): Promise<string> {
  if (process.stdin.isTTY) return ""
  const bun = (
    globalThis as { Bun?: { stdin: { text(): Promise<string>; stream?: () => ReadableStream<Uint8Array> } } }
  ).Bun
  if (bun) {
    if (isComplete && typeof bun.stdin.stream === "function") {
      const reader = bun.stdin.stream().getReader()
      const decoder = new TextDecoder()
      let text = ""
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          text += decoder.decode(value, { stream: true })
          if (isComplete(text)) break
        }
        text += decoder.decode()
      } finally {
        reader.cancel().catch(() => undefined)
      }
      return text
    }
    return bun.stdin.text()
  }
  const chunks: Buffer[] = []
  try {
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : (chunk as Buffer))
      if (isComplete?.(Buffer.concat(chunks).toString("utf8"))) break
    }
  } finally {
    process.stdin.destroy()
  }
  return Buffer.concat(chunks).toString("utf8")
}

function isCompleteJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

async function readStdinPayload(): Promise<Record<string, unknown>> {
  try {
    const text = await readTextWithTimeout(() => readStdinText(isCompleteJson))
    if (!text.trim()) return {}
    const parsed = JSON.parse(text) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export async function runHookSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(
      [
        "Usage: rove hook <cleanup|setup>",
        "",
        "User-facing hook maintenance (activity verbs are invoked internally by engines):",
        "  cleanup   Remove settings-managed activity hooks after an engine mod takes over",
        "  setup     Deprecated no-op that cleans up legacy WorktreeCreate sync hooks",
        "",
      ].join("\n"),
    )
    return
  }
  if (verb === "setup") {
    await runHookSetup(rest)
    return
  }
  if (verb === "cleanup") {
    await runHookCleanup()
    return
  }
  try {
    if (!verb || !isEngineActivityKind(verb) || readRoveEnv("HEADLESS") === "1") return

    const payload = await readStdinPayload()
    const payloadFlag = flagValue(rest, "--payload")
    if (payloadFlag) {
      try {
        const extra: unknown = JSON.parse(payloadFlag)
        if (extra && typeof extra === "object" && !Array.isArray(extra)) {
          Object.assign(payload, extra as Record<string, unknown>)
        }
      } catch {}
    }
    const taskId = flagValue(rest, "--task-id")
    const envTaskId = process.env.ROVE_TASK_ID
    const envTabId = process.env.ROVE_TAB_ID
    const engine = flagValue(rest, "--engine")
    const adapters = activityHookAdapters().filter((a) => !engine || a.vendor === engine)
    if (!taskId && adapters.some((a) => a.isUnattendedSession?.(process.env) === true)) return
    let cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : undefined
    for (const adapter of adapters) {
      if (cwd) break
      cwd = adapter.cwdFromPayload?.(payload)
    }
    cwd ||= process.cwd()
    let detail: EngineActivityDetail | undefined
    for (const adapter of adapters) {
      detail = adapter.activityDetailFromPayload(verb, payload)
      if (detail) break
    }
    let session: EngineSessionRef | undefined
    for (const adapter of adapters) {
      session = adapter.sessionFromPayload(payload)
      if (session) break
    }

    const client = await connectIfRunning()
    if (!client) return
    try {
      const effectiveTaskId = taskId ?? envTaskId
      await client.request("engine.reportEvent", {
        ...(effectiveTaskId ? { taskId: effectiveTaskId } : { cwd }),
        kind: verb,
        ...(engine ? { engine } : {}),
        ...(envTabId ? { tabId: envTabId } : {}),
        ...(detail ? { detail } : {}),
        ...(session ? { sessionId: session.sessionId } : {}),
        ...(session?.transcriptPath ? { transcriptPath: session.transcriptPath } : {}),
      })
    } finally {
      client.close()
    }
  } catch (err) {
    if (readRoveEnv("HOOK_DEBUG")) {
      console.error(`[rove hook] ${verb} failed:`, err instanceof Error ? err.message : String(err))
    }
  }
}

const SYNC_SETTING_KEY = "externalWorktreeSync"

function worktreeSyncAdapters() {
  return activityHookAdapters().filter((a) => a.supportsWorktreeSync())
}

function globalSettingsPath(): string | undefined {
  return worktreeSyncAdapters()[0]?.globalSettingsPath()
}

function persistedSyncPath(stored: string | undefined): string | undefined {
  if (!stored || stored === "off") return undefined
  if (stored === "global") return globalSettingsPath()
  if (stored.startsWith("repo:")) return join(resolve(stored.slice(5)), ".claude", "settings.json")
  return stored
}

export async function ensureGlobalRoveHooks(opts: { quiet?: boolean } = {}): Promise<string[]> {
  const notices: string[] = []
  try {
    const toolEvents = modsWantToolEvents()
    for (const a of activityHookAdapters()) {
      const external = await a.externallyManagedHooks?.()
      if (external) {
        if (external.notice) {
          if (opts.quiet) notices.push(external.notice)
          else process.stderr.write(`\n${external.notice}\n`)
        }
        continue
      }
      const enginePath = a.globalSettingsPath()
      if (!enginePath) continue
      await a.installActivityHooks(enginePath, { toolEvents, quiet: opts.quiet })
      await a.removeWorktreeWatchHook(enginePath)
    }
    await cleanupWorktreeSyncHook()
  } catch {}
  return notices
}

function modsWantToolEvents(): boolean {
  try {
    for (const entry of loadModRegistry().mods) {
      if (!entry.enabled) continue
      try {
        if (readModManifest(entry.root).manifest.events.some((e) => e.on.startsWith("tool."))) return true
      } catch {}
    }
  } catch {}
  return false
}

async function cleanupWorktreeSyncHook(): Promise<void> {
  const adapters = worktreeSyncAdapters()
  if (adapters.length === 0) return
  const stored = getPersistedString(SYNC_SETTING_KEY)
  const paths = new Set<string>()
  for (const adapter of adapters) {
    const file = adapter.globalSettingsPath()
    if (file) paths.add(file)
  }
  const prev = persistedSyncPath(stored)
  if (prev) paths.add(prev)
  for (const a of adapters) for (const p of paths) await a.removeWorktreeSyncHook(p)
  if (stored !== "off") setPersistedString(SYNC_SETTING_KEY, "off")
}

async function runHookCleanup(): Promise<void> {
  const managed = activityHookAdapters().filter((a) => a.externallyManagedHooks !== undefined)
  const cleanedPaths: string[] = []
  for (const adapter of managed) {
    const path = adapter.globalSettingsPath()
    if (!path) continue
    await adapter.removeActivityHooks(path)
    await adapter.removeWorktreeWatchHook(path)
    cleanedPaths.push(path)
  }
  if (cleanedPaths.length === 0) {
    process.stdout.write("rove hook cleanup: no externally managed engine hook adapter — nothing to do.\n")
    return
  }
  process.stdout.write(
    [
      `rove hook cleanup: removed Rove's settings-managed hooks from ${cleanedPaths.join(", ")}.`,
      "Only Rove's own entries were touched; your other hooks are intact.",
      "The engine mod's hooks now carry these events (if the mod",
      "is not installed, the next Rove launch reinstalls the settings-managed set).",
      "",
    ].join("\n"),
  )
}

async function runHookSetup(_argv: readonly string[]): Promise<void> {
  await cleanupWorktreeSyncHook()
  process.stdout.write(
    [
      "rove hook setup is deprecated and now a no-op (cleanup only).",
      "",
      "The old external-worktree sync used a global WorktreeCreate hook, which is",
      "a VCS provider hook — its presence broke `claude --worktree` / EnterWorktree",
      "in every repo. Any hook Rove previously installed has been removed.",
      "",
      "A worktree Rove did not create never becomes a task on its own. To add one,",
      "use the New Task dialog or `rove adopt`.",
      "",
    ].join("\n"),
  )
}
