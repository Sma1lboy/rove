import {
  engineUnknownIn,
  foregroundEngineIn,
  parsePsSnapshot,
  psSnapshot,
} from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { type TaskSessionRow, unregisteredTabIds } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { F } from "../../verbs/flags.ts"
import type { VerbContext, VerbSpec } from "../../verbs/types.ts"

type PtySessionRow = {
  key: string
  alive?: boolean
  pid?: number | null
  title?: string
  command?: readonly string[]
  exit?: { code: number | null; signal: string | null; at: string } | null
}

async function daemonSection(): Promise<unknown> {
  const { connectIfRunning } = await import("@sma1lboy/rove-daemon/client/daemon-process.ts")
  let client: Awaited<ReturnType<typeof connectIfRunning>> = null
  try {
    client = await connectIfRunning()
    if (!client) return null
    // biome-ignore lint/suspicious/noExplicitAny: one generic protocol call site, same as simpleRpc.
    return await client.request("debug.inspect" as any, {})
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  } finally {
    client?.close()
  }
}

async function sessionsSection(taskId: string | undefined): Promise<unknown> {
  const [{ RoveDaemonClient }, { defaultPtyHostSocketPath }] = await Promise.all([
    import("@sma1lboy/rove-daemon/client/index.ts"),
    import("@sma1lboy/rove-daemon/daemon/infra/paths.ts"),
  ])
  const client = new RoveDaemonClient(defaultPtyHostSocketPath())
  let sessions: PtySessionRow[]
  try {
    await client.connect()
    const res = await client.request<{ sessions?: PtySessionRow[] }>("pty.list", {})
    sessions = res.sessions ?? []
  } catch {
    return null
  } finally {
    client.close()
  }
  if (taskId) sessions = sessions.filter((s) => s.key.startsWith(`${taskId}::`))
  let rows: ReturnType<typeof parsePsSnapshot> | null = null
  try {
    const pids = sessions.map((s) => s.pid).filter((pid): pid is number => typeof pid === "number" && pid > 0)
    rows = parsePsSnapshot(await psSnapshot(pids))
  } catch {
    rows = null
  }
  return sessions.map((s) => {
    const walkable = rows !== null && typeof s.pid === "number" && s.pid > 0 && !engineUnknownIn(rows, s.pid)
    const found = walkable && rows ? foregroundEngineIn(rows, s.pid as number) : null
    return {
      key: s.key,
      alive: s.alive,
      pid: s.pid ?? null,
      title: s.title || null,
      exit: s.exit ?? null,
      foreground: walkable ? (found ? { vendor: found.vendor, pid: found.pid, argv: found.argv } : null) : "unknown",
    }
  })
}

async function sessionExitsSection(taskId: string | undefined): Promise<unknown> {
  try {
    const { compareByExitAtDesc, readPtyExitRecords } = await import(
      "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
    )
    const records = Object.values(readPtyExitRecords()).sort(compareByExitAtDesc)
    return taskId ? records.filter((r) => r.key.startsWith(`${taskId}::`)) : records
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

export function tabsSection(taskId: string | undefined, sessions: unknown): unknown {
  const live: TaskSessionRow[] = Array.isArray(sessions)
    ? sessions.filter((s): s is TaskSessionRow => typeof (s as { key?: unknown })?.key === "string")
    : []
  try {
    const state = loadStateFile()
    const out: Record<string, unknown> = {}
    const prefix = "terminalTabs."
    for (const [key, value] of Object.entries(state)) {
      if (!key.startsWith(prefix)) continue
      const id = key.slice(prefix.length)
      if (taskId && id !== taskId) continue
      const snap = value as TabsState
      if (!snap || !Array.isArray(snap.tabs)) continue
      const unregistered = unregisteredTabIds(snap, id, live)
      out[id] = {
        activeId: snap.activeId,
        tabs: snap.tabs.map((t) => ({
          id: t.id,
          kind: t.kind,
          title: t.title ?? null,
          vendor: (t as { vendor?: string }).vendor ?? null,
          liveVendor: t.liveVendor ?? null,
          lastTitle: t.lastTitle ?? null,
          autoTitle: t.autoTitle ?? null,
        })),
        ...(unregistered.length > 0 ? { unregistered } : {}),
      }
    }
    for (const s of live) {
      const id = s.key.split("::")[0] ?? ""
      if (!id || out[id] !== undefined || (taskId && id !== taskId)) continue
      const unregistered = unregisteredTabIds(undefined, id, live)
      if (unregistered.length > 0) out[id] = { activeId: null, tabs: [], unregistered }
    }
    return out
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

async function inspect(ctx: VerbContext): Promise<unknown> {
  const taskId = ctx.args.str("task-id")
  const [daemon, sessions, sessionExits] = await Promise.all([
    daemonSection(),
    sessionsSection(taskId),
    sessionExitsSection(taskId),
  ])
  return { daemon, sessions, sessionExits, tabs: tabsSection(taskId, sessions), at: new Date().toISOString() }
}

export const INSPECT_VERB: VerbSpec = {
  name: "inspect",
  brief: "Full diagnostic dump of one task or the fleet: activity, sessions, exits, tabs.",
  group: "read",
  summary:
    "Production diagnostics in one read: daemon activity registry (raw states, probe vendors, watchdogs), pty-host sessions joined with a live process-tree engine walk, durable session death records (exit code/signal/output tail), and the persisted tab snapshots the sidebar renders from. Read-only; missing daemon/host degrade to null.",
  flags: [F.taskId(false)],
  offline: true,
  handler: inspect,
}
