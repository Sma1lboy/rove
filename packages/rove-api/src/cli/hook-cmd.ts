import { join, resolve } from "node:path"
import { stateDirIsDefault } from "@sma1lboy/rove-core/engine/core/vendor-home.ts"
import { activityHookAdapters } from "@sma1lboy/rove-core/engine/hooks/hook-adapter.ts"
import { isEngineActivityKind } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { hookEnv, hookReport } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import {
  keepAgentsSetUp,
  modsWantToolEvents,
  takeEveryAgentOut,
} from "@sma1lboy/rove-core/engine/routing/agent-setup.ts"
import { flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { getPersistedString, setPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { connectIfRunning } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { type HookRecord, writeHookRecord } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import type { DocNotice } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"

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

export const HOOK_USAGE = [
  "Usage: rove hook <cleanup|setup>",
  "",
  "User-facing hook maintenance (activity verbs are invoked internally by engines):",
  "  cleanup   Remove settings-managed activity hooks after an engine mod takes over",
  "            --all: take Rove's hooks and skill out of every engine, for example before",
  "            you uninstall Rove; Settings → Engines puts them back",
  "  setup     Deprecated no-op that cleans up legacy WorktreeCreate sync hooks",
  "",
].join("\n")

export async function runHookSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(HOOK_USAGE)
    return
  }
  if (verb === "setup") {
    await runHookSetup(rest)
    return
  }
  if (verb === "cleanup") {
    if (rest.length === 1 && rest[0] === "--all") return takeRoveOut()
    if (rest.length > 0) {
      process.stderr.write(`rove hook cleanup: unknown option "${rest.join(" ")}"\n\n${HOOK_USAGE}`)
      process.exitCode = 2
      return
    }
    await runHookCleanup()
    return
  }
  try {
    if (!verb || !isEngineActivityKind(verb)) return
    const at = Date.now() - process.uptime() * 1000
    const stdin = await readTextWithTimeout(() => readStdinText(isCompleteJson)).catch(() => "")
    const record = { args: argv, cwd: process.cwd(), env: hookEnv(process.env), stdin }
    const report = hookReport(record)
    if (!report) return
    const client = await connectIfRunning()
    if (!client) {
      if (report.taskId) await writeHookRecord(record, at)
      return
    }
    try {
      await client.request("engine.reportEvent", report)
      if (verb === "turn-start") await tellDocChanges(client, record)
    } finally {
      client.close()
    }
  } catch (err) {
    if (readRoveEnv("HOOK_DEBUG")) {
      console.error(`[rove hook] ${verb} failed:`, err instanceof Error ? err.message : String(err))
    }
  }
}

async function tellDocChanges(client: RoveDaemonClient, { args, env }: HookRecord): Promise<void> {
  const engine = flagValue(args, "--engine")
  const say = activityHookAdapters().find((a) => a.vendor === engine)?.turnContext
  const { ROVE_TASK_ID: taskId, ROVE_TAB_ID: tabId } = env
  if (!say || !taskId || !tabId) return
  const { text } = await client.request<DocNotice>("doc.notice", { taskId, tabId })
  if (text) process.stdout.write(say(text))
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

export async function setUpAgentsAtLaunch(): Promise<string[]> {
  const notices = await keepAgentsSetUp({ refresh: true })
  if (stateDirIsDefault()) await cleanupWorktreeSyncHook().catch(() => {})
  return notices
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
      "is not installed, Rove puts back the settings-managed set).",
      "",
    ].join("\n"),
  )
}

async function takeRoveOut(): Promise<void> {
  const left = await takeEveryAgentOut()
  if (left.length === 0) {
    process.stdout.write("rove hook cleanup: Rove's hooks and skill are out of every engine.\n")
    return
  }
  process.stderr.write(`rove hook cleanup: still there, remove them by hand:\n${left.map((f) => `  ${f}\n`).join("")}`)
  process.exitCode = 1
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
