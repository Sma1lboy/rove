import type { ModRuntime } from "../../mods/runtime.ts"
import type { DaemonActivityRegistry } from "../activity/activity-registry.ts"
import { type OpenTurns, exitedByUser } from "../activity/open-turns.ts"
import { startFileWatchTrigger } from "../automations/file-watch-trigger.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { defaultPtyExitsPath } from "../infra/paths.ts"
import type { AttentionInboxStore } from "../stores/attention-inbox.ts"
import { type DeliveryDeps, markDeliveryMissing } from "../stores/delivery-ops.ts"
import { ENGINE_EXIT_BANNER, type PtyExitRecord, readPtyExitStore, requestedExit } from "./pty-exit-store.ts"

const DEBOUNCE_MS = 250
export type PtyOwnerResolver = (taskId: string, tabId: string, at?: number) => string

const finiteTime = (iso: string): number | undefined => {
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : undefined
}

const KEY_RE = /^(.+?)::(.+)$/

export interface PtyExitWatchOptions {
  readonly homeDir?: string
  readonly mods: () => Pick<ModRuntime, "handleUiReport"> | null
  readonly activity?: Pick<DaemonActivityRegistry, "recordEngineDeath" | "report">
  readonly inbox?: Pick<AttentionInboxStore, "recordEngineDeath" | "record">
  readonly deliveries?: DeliveryDeps
  readonly turns?: Pick<OpenTurns, "died" | "close">
  readonly log?: (line: string) => void
  readonly onStartupFailure?: (taskId: string, tabId: string) => void
  readonly ownerOf?: PtyOwnerResolver
  readonly path?: string
}

export function startPtyExitWatch(opts: PtyExitWatchOptions): () => void {
  const path = opts.path ?? defaultPtyExitsPath(opts.homeDir)
  const ownerOf = opts.ownerOf ?? ((taskId: string) => taskId)
  const seen = new Map<string, string>()
  let baselined = false

  const sweep = (): void => {
    const host = opts.mods()
    if (!host && !opts.onStartupFailure) return
    const { records, readable } = readPtyExitStore(path)
    if (!readable) return
    for (const [storeKey, record] of Object.entries(records)) {
      if (seen.get(storeKey) === record.at) continue
      seen.set(storeKey, record.at)
      if (!baselined || requestedExit(record)) continue
      host?.handleUiReport({ kind: "session.exited", ...exitReport(record, ownerOf) })
      publishDeath(record)
    }
    baselined = true
    for (const key of seen.keys()) if (!(key in records)) seen.delete(key)
  }

  const publishDeath = (record: PtyExitRecord): void => {
    const registry = opts.activity
    if (!registry && !opts.inbox && !opts.deliveries && !opts.onStartupFailure) return
    const death = engineDeathOf(record)
    if (!death) {
      const [, quitTask, quitTab] = KEY_RE.exec(record.key) ?? []
      if (!quitTask || !quitTab) return
      const quitAt = finiteTime(record.at)
      const owner = ownerOf(quitTask, quitTab, quitAt)
      registry?.report(owner, "turn-interrupted", undefined, quitTab, undefined, undefined, undefined, quitAt)
      opts.inbox
        ?.record(owner, "turn-interrupted", undefined, quitTab, quitAt)
        .catch((err) => opts.log?.(`pty-exit inbox: ${String(err)}`))
      void opts.turns?.close(owner, quitTab)
      return
    }
    const { taskId: keyTask, tabId, exit, at } = death
    const taskId = ownerOf(keyTask, tabId, at)
    if (
      exit.code !== null &&
      exit.code > 0 &&
      exit.code < 128 &&
      !exit.signal &&
      (record.layer === "engine" || record.tail.some((line) => ENGINE_EXIT_BANNER.test(line)))
    )
      opts.onStartupFailure?.(taskId, tabId)
    const dead = (): void => registry?.recordEngineDeath(taskId, tabId, exit, at)
    const settling = opts.turns
      ?.died(taskId, tabId, exit, at)
      .catch((err) => opts.log?.(`pty-exit turn: ${String(err)}`))
    if (settling) void settling.then(dead)
    else dead()
    opts.inbox
      ?.recordEngineDeath(taskId, tabId, { exit }, at)
      .catch((err) => opts.log?.(`pty-exit inbox: ${String(err)}`))
    if (opts.deliveries) {
      void markDeliveryMissing(opts.deliveries, {
        taskId,
        tabId,
        cause: "engine-dead",
        scope: "all",
        exactTab: true,
        note: exit.lastLine ?? `engine exited (code ${exit.code ?? "?"}${exit.signal ? `, ${exit.signal}` : ""})`,
      }).catch((err) => opts.log?.(`pty-exit delivery: ${String(err)}`))
    }
  }

  const stop = startFileWatchTrigger({
    filePath: path,
    debounceMs: DEBOUNCE_MS,
    onTrigger: sweep,
    onError: (err) => opts.log?.(`pty-exit watch: ${String(err)}`),
  })
  const initial = readPtyExitStore(path)
  if (initial.readable) {
    for (const [storeKey, record] of Object.entries(initial.records)) seen.set(storeKey, record.at)
    baselined = true
  }
  return stop
}

export function sessionClosed(
  activity: Pick<DaemonActivityRegistry, "report" | "clearTab" | "stateOf">,
  ownerOf: PtyOwnerResolver,
  turns?: Pick<OpenTurns, "report">,
): (key: string, at: number) => void {
  return (key, at) => {
    const [, keyTask, tabId] = KEY_RE.exec(key) ?? []
    if (!keyTask || !tabId) return
    const taskId = ownerOf(keyTask, tabId.split("::")[0] ?? tabId, at)
    if (tabId.includes("::")) return activity.clearTab(taskId, tabId)
    const state = activity.stateOf(taskId, tabId)
    if (state === "running" || state === "permission_needed")
      activity.report(taskId, "turn-interrupted", undefined, tabId, undefined, undefined, undefined, at)
    void turns?.report(taskId, tabId, "turn-interrupted", at).catch((err) => logDaemonError("session-closed", err))
  }
}

export function engineDeathOf(record: PtyExitRecord): {
  taskId: string
  tabId: string
  exit: { code: number | null; signal: string | null; lastLine?: string }
  at: number
} | null {
  if (requestedExit(record) || isEngineQuit(record)) return null
  const match = KEY_RE.exec(record.key)
  const taskId = match?.[1]
  const tabId = match?.[2]
  if (!taskId || !tabId) return null
  const at = Date.parse(record.at)
  if (!Number.isFinite(at)) return null
  const lastLine = lastErrorLine(record.tail)
  return { taskId, tabId, exit: { code: record.code, signal: record.signal, ...(lastLine ? { lastLine } : {}) }, at }
}

export function isEngineQuit(record: PtyExitRecord): boolean {
  return exitedByUser(record) || (record.layer === "engine" && record.code === null && record.signal === null)
}

export function lastErrorLine(tail: readonly string[]): string | undefined {
  let last: string | undefined
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = (tail[i] ?? "").trim()
    if (line.length === 0) continue
    if (ENGINE_EXIT_BANNER.test(line)) return line
    last ??= line
  }
  return last
}

function exitReport(
  record: PtyExitRecord,
  ownerOf: PtyOwnerResolver,
): { taskId?: string; detail: Record<string, unknown> } {
  const match = KEY_RE.exec(record.key)
  return {
    ...(match?.[1] ? { taskId: match[2] ? ownerOf(match[1], match[2], finiteTime(record.at)) : match[1] } : {}),
    detail: {
      key: record.key,
      ...(match?.[2] ? { tabId: match[2] } : {}),
      pid: record.pid,
      code: record.code,
      signal: record.signal,
      exitedAt: record.at,
      tail: record.tail,
    },
  }
}
