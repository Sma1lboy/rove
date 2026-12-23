import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

interface ActivityEntry {
  readonly state: string
  readonly at: number
  readonly detail?: { readonly failure?: string; readonly note?: string; readonly exit?: unknown }
}

export interface ActivityRegistry {
  readonly tasks: Record<string, ActivityEntry>
  readonly tabs: Record<string, Record<string, ActivityEntry>>
}

export interface ActivityView {
  readonly state: string
  readonly at: string
  readonly forMs: number
  readonly detail?: ActivityEntry["detail"]
  readonly source?: "screen"
}

export const ACTIVITY_STATES_DOC =
  "`.activity.state` is one of: `idle` (at rest), `running` (a turn is in progress), `turn_complete` (a turn finished — also at rest; treat it like idle when deciding whether the engine is free), `permission_needed` (blocked on an approval prompt), `rate_limited` (clears on its own), `error` (the last turn failed; `.activity.detail.note` carries the engine's text, and `.activity.source: \"screen\"` means it was read off the engine's own screen because the engine reported nothing), `dead` (the engine process exited; the tab's exit record says how)."

const AT_REST = new Set(["idle", "turn_complete"])
export const ENGINE_BUSY = new Set(["running", "permission_needed"])

export async function readActivityRegistry(daemon: DaemonRpc): Promise<ActivityRegistry | null> {
  try {
    const dbg = await daemon.request<{ activity?: Partial<ActivityRegistry> }>("debug.inspect")
    return { tasks: dbg?.activity?.tasks ?? {}, tabs: dbg?.activity?.tabs ?? {} }
  } catch {
    return null
  }
}

export async function activityView(
  registry: ActivityRegistry | null,
  task: SerializedTask,
  tab?: string,
): Promise<ActivityView | null> {
  const entry = tab ? registry?.tabs[task.id]?.[tab] : registry?.tasks[task.id]
  if (!entry) return null
  const base = {
    state: entry.state,
    at: new Date(entry.at).toISOString(),
    forMs: Math.max(0, Date.now() - entry.at),
    ...(entry.detail ? { detail: entry.detail } : {}),
  }
  const atRest = AT_REST.has(entry.state)
  if (tab || !(atRest || entry.state === "running")) return base
  const { engineScreenError } = await import("./engine-screen.ts")
  const note = await engineScreenError(task, { last: !atRest })
  return note ? { ...base, state: "error", detail: { failure: "other", note }, source: "screen" } : base
}
