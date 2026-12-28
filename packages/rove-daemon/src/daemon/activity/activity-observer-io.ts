import { settledList } from "../../client/emptied-host.ts"
import { RoveDaemonClient } from "../../client/index.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { defaultPtyExitsPath, defaultPtyHostSocketPath } from "../infra/paths.ts"
import {
  engineExitCodeFromTail,
  plainTail,
  readPtyExitRecords,
  recordEngineExit,
  wrapperBannerCodeFromTail,
} from "../pty/pty-exit-store.ts"
import { type PtyOwnerResolver, engineDeathOf } from "../pty/pty-exit-watch.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { ActivityObserverIo, ObservedPtySession } from "./activity-observer.ts"
import type { DaemonActivityRegistry } from "./activity-registry.ts"
import type { OpenTurns } from "./open-turns.ts"

const BANNER_OVERLAP_BYTES = 256

export async function evictPtySession(
  homeDir: string | undefined,
  key: string,
  expectedGeneration: string,
  expectedOffset: number,
): Promise<{ evicted: boolean; reason?: string }> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    return await client.request<{ evicted: boolean; reason?: string }>("pty.evict", {
      key,
      expectedGeneration,
      expectedOffset,
    })
  } catch (err) {
    return { evicted: false, reason: err instanceof Error ? err.message : String(err) }
  } finally {
    client.close()
  }
}

async function peekPtyTail(homeDir: string | undefined, key: string): Promise<{ tail: string; cols?: number }> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    const result = await client.request<{ data?: string; cols?: number }>("pty.peek", { key })
    return { tail: Buffer.from(result.data ?? "", "base64").toString("utf8"), cols: result.cols }
  } catch {
    return { tail: "" }
  } finally {
    client.close()
  }
}

async function scanPtyExitBanner(
  homeDir: string | undefined,
  key: string,
  sinceOffset: number,
): Promise<{ offset: number; died: boolean } | null> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    const result = await client.request<{ data?: string; offset?: number; cols?: number }>("pty.peek", {
      key,
      sinceOffset,
    })
    const raw = Buffer.from(result.data ?? "", "base64").toString("utf8")
    const offset = typeof result.offset === "number" ? result.offset : sinceOffset
    if (wrapperBannerCodeFromTail(plainTail(raw)) === null) {
      return { offset: Math.max(sinceOffset, offset - BANNER_OVERLAP_BYTES), died: false }
    }
    const path = defaultPtyExitsPath(homeDir)
    if (!readPtyExitRecords(path)[`${key}#engine`])
      recordEngineExit({ key, pid: null, at: new Date().toISOString(), tail: raw, cols: result.cols }, path)
    logDaemonInfo("engine-exit", `recorded a launch that never ran an engine in ${key}`)
    return { offset, died: true }
  } catch (err) {
    logDaemonInfo("engine-exit", `banner scan failed for ${key}: ${String(err)}`)
    return null
  } finally {
    client.close()
  }
}

export async function listObservedPtyHost(
  homeDir: string | undefined,
): Promise<{ readonly pid: number | null; readonly sessions: readonly ObservedPtySession[] } | null> {
  const client = new RoveDaemonClient(defaultPtyHostSocketPath(homeDir))
  try {
    await client.connect()
    const result = await client.request<{
      pid?: number
      emptyIsFinal?: boolean
      sessions?: Array<{
        key?: string
        alive?: boolean
        pid?: number | null
        title?: string
        totalBytes?: number
        lastActiveAt?: number
        restored?: boolean
        evicted?: boolean
        generation?: string
        command?: readonly unknown[]
        programStatusEvent?: import("./program-status-event").ProgramStatusEvent
        exit?: { code: number | null; signal: string | null } | null
        interruptedAt?: number
      }>
    }>("pty.list")
    if (!settledList(homeDir, { sessions: result.sessions ?? [], emptyIsFinal: result.emptyIsFinal })) return null
    const sessions = (result.sessions ?? []).map((s) => ({
      key: s.key ?? "",
      programStatusEvent: s.programStatusEvent && { ...s.programStatusEvent, host: result.pid },
      alive: s.alive === true,
      pid: typeof s.pid === "number" ? s.pid : null,
      title: typeof s.title === "string" ? s.title : "",
      totalBytes: typeof s.totalBytes === "number" ? s.totalBytes : 0,
      lastActiveAt: typeof s.lastActiveAt === "number" ? s.lastActiveAt : undefined,
      restored: s.restored === true,
      evicted: s.evicted === true,
      generation: typeof s.generation === "string" ? s.generation : undefined,
      exit: s.exit,
      interruptedAt: s.interruptedAt,
      command: Array.isArray(s.command) ? s.command.filter((arg): arg is string => typeof arg === "string") : undefined,
    }))
    return { pid: result.pid ?? null, sessions }
  } catch {
    return null
  } finally {
    client.close()
  }
}

function handleEngineAbsentAtStart(
  homeDir: string | undefined,
  key: string,
  activity: Pick<DaemonActivityRegistry, "recordEngineDeath"> | undefined,
  ownerOf: PtyOwnerResolver,
  turns: Pick<OpenTurns, "died"> | undefined,
): void | Promise<void> {
  const path = defaultPtyExitsPath(homeDir)
  const existing = readPtyExitRecords(path)[`${key}#engine`]
  if (existing) {
    const death = engineDeathOf(existing)
    if (death) {
      const owner = ownerOf(death.taskId, death.tabId, death.at)
      activity?.recordEngineDeath(owner, death.tabId, death.exit, death.at)
      return turns?.died(owner, death.tabId, death.exit, death.at)
    }
    return
  }
  return peekPtyTail(homeDir, key)
    .then((peeked) => {
      if (engineExitCodeFromTail(plainTail(peeked.tail)) === null) return
      recordEngineExit({ key, pid: null, at: new Date().toISOString(), ...peeked, atApproximate: true }, path)
      logDaemonInfo("engine-exit", `recorded an unwatched death in ${key} (exit time unknown)`)
    })
    .catch((err) => logDaemonInfo("engine-exit", `boot record failed for ${key}: ${String(err)}`))
}

export function createActivityObserverIo(
  homeDir: string | undefined,
  runtime: Pick<DaemonRuntimeAdapter, "foregroundEngines" | "titleTurnHint" | "screenAsks">,
  activity?: Pick<DaemonActivityRegistry, "recordEngineDeath">,
  ownerOf: PtyOwnerResolver = (taskId) => taskId,
  turns?: OpenTurns,
  updating?: (taskId: string, tabId: string) => boolean,
): ActivityObserverIo {
  return {
    onEngineExit({ key, vendor, pid, taskId, tabId }) {
      if (updating?.(taskId, tabId)) return
      const pending = peekPtyTail(homeDir, key)
        .then((peeked) =>
          recordEngineExit({ key, vendor, pid, at: new Date().toISOString(), ...peeked }, defaultPtyExitsPath(homeDir)),
        )
        .catch((err) => logDaemonInfo("engine-exit", `record failed for ${key}: ${String(err)}`))
      logDaemonInfo("engine-exit", `${vendor} (pid ${pid ?? "?"}) gone from live session ${key}`)
      return pending
    },
    onEngineAbsentAtStart: ({ key }) => handleEngineAbsentAtStart(homeDir, key, activity, ownerOf, turns),
    onTurnOver: (taskId, tabId) => turns?.close(taskId, tabId),
    scanEngineExitBanner: ({ key, sinceOffset }) => scanPtyExitBanner(homeDir, key, sinceOffset),
    listSessions: async () => (await listObservedPtyHost(homeDir))?.sessions ?? null,
    foregroundEngines: (pids) => runtime.foregroundEngines(pids),
    titleTurnHint: (vendor, title, statusLost) => runtime.titleTurnHint(vendor, title, statusLost),
    screenAsks: async (vendor, key, announced) => (await runtime.screenAsks?.(vendor, key, homeDir, announced)) ?? null,
  }
}
