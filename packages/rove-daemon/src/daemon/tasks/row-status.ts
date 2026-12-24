import { STATUS_PRIORITY } from "../activity/status-priority.ts"
import type { TaskActivityState } from "../contracts/contracts.ts"

export type RowStatusKind = "busy" | "attention" | "running" | "needs-input" | "unseen" | "idle"

export type RowStatusReason = "rate_limited" | "error" | "dead" | "restored" | "job" | "deleting" | "delete_failed"

export interface RowStatus {
  readonly kind: RowStatusKind
  readonly reason?: RowStatusReason
  readonly since: number
  readonly state?: TaskActivityState
  readonly autoResumes?: boolean
}

export interface TabStatus extends RowStatus {
  readonly alive: boolean
  readonly restored: boolean
  readonly tracked: boolean
  readonly engine?: string
  readonly queue?: string
  readonly pane?: string
}

export interface TaskStatus {
  readonly task: RowStatus
  readonly tabs: Readonly<Record<string, TabStatus>>
}

export interface TabStatusInput {
  readonly activity?: { readonly state: TaskActivityState; readonly at: number }
  readonly pending?: { readonly state: string; readonly at: number }
  readonly viewed: boolean
  readonly handledAt?: number
  readonly session?: { readonly alive: boolean; readonly restored: boolean }
  readonly engine?: string
  readonly autoResumes?: boolean
}

const ATTENTION_STATES: ReadonlySet<string> = new Set(["rate_limited", "error", "dead"])

export function tabStatus(input: TabStatusInput): TabStatus {
  const session = {
    alive: input.session?.alive ?? false,
    restored: input.session?.restored ?? false,
    tracked: input.activity !== undefined || input.pending !== undefined,
    ...(input.engine && input.session?.alive ? { engine: input.engine } : {}),
  }
  const a = input.activity
  const handled = a !== undefined && input.handledAt !== undefined && input.handledAt >= a.at
  if (session.restored && input.pending?.state === "restored") {
    return { kind: "attention", reason: "restored", since: input.pending.at, ...session }
  }
  if (a && ATTENTION_STATES.has(a.state) && !handled) {
    return {
      kind: "attention",
      reason: a.state as RowStatusReason,
      since: a.at,
      state: a.state,
      ...(a.state === "rate_limited" && input.autoResumes ? { autoResumes: true } : {}),
      ...session,
    }
  }
  if (a?.state === "running") return { kind: "running", since: a.at, state: a.state, ...session }
  if (a?.state === "permission_needed" && !handled) {
    return { kind: "needs-input", since: a.at, state: a.state, ...session }
  }
  if (input.pending && !input.viewed && input.pending.state === "turn_complete") {
    return { kind: "unseen", since: input.pending.at, ...(a ? { state: a.state } : {}), ...session }
  }
  return { kind: "idle", since: a?.at ?? 0, ...(a ? { state: a.state } : {}), ...session }
}

export function withPaneAsk(status: TabStatus, ask: { readonly pane: string; readonly at: number }): TabStatus {
  if (STATUS_PRIORITY[status.kind] <= STATUS_PRIORITY["needs-input"]) return status
  const { reason: _reason, autoResumes: _autoResumes, ...rest } = status
  return { ...rest, kind: "needs-input", since: ask.at, state: "permission_needed", pane: ask.pane }
}

export function taskStatus(
  tabs: Readonly<Record<string, TabStatus>>,
  extra: {
    readonly tabless?: RowStatus
    readonly job?: { readonly at: number }
    readonly deletion?: { readonly failed: boolean; readonly at: number }
  } = {},
): RowStatus {
  if (extra.deletion?.failed) return { kind: "attention", reason: "delete_failed", since: extra.deletion.at }
  if (extra.deletion) return { kind: "busy", reason: "deleting", since: extra.deletion.at }
  if (extra.job) return { kind: "busy", reason: "job", since: extra.job.at }
  let best: RowStatus = { kind: "idle", since: 0 }
  for (const status of [...Object.values(tabs), ...(extra.tabless ? [extra.tabless] : [])]) {
    const better =
      STATUS_PRIORITY[status.kind] < STATUS_PRIORITY[best.kind] ||
      (status.kind === best.kind &&
        (Boolean(best.autoResumes) !== Boolean(status.autoResumes) ? !status.autoResumes : status.since > best.since))
    if (better)
      best = {
        kind: status.kind,
        since: status.since,
        ...(status.reason ? { reason: status.reason } : {}),
        ...(status.state ? { state: status.state } : {}),
        ...(status.autoResumes ? { autoResumes: true } : {}),
      }
  }
  return best
}

export function sameTaskStatus(a: TaskStatus | undefined, b: TaskStatus): boolean {
  return a !== undefined && JSON.stringify(a) === JSON.stringify(b)
}
