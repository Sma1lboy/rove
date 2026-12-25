import type { TaskRow } from "rove-bridge/protocol"
import { RAIL_STATES, type RailState, stateOf } from "../rail/rail-states.ts"

export type MachineFix = "install-rove" | "update-rove"

export interface ConnectFailure {
  readonly step: "failed"
  readonly target: string
  readonly reason: string
  readonly fix?: { readonly id: MachineFix; readonly runs: string }
  readonly command?: { readonly on: "here" | "there"; readonly text: string }
  readonly detail?: string
}

export type ConnectStep =
  | { readonly step: "added"; readonly alias: string; readonly version: string | null; readonly already?: true }
  | { readonly step: "host-key"; readonly target: string; readonly fingerprints: readonly string[] }
  | ConnectFailure

const REASONS: ReadonlySet<string> = new Set([
  "bad-address",
  "host-key-mismatch",
  "this-machine",
  "too-old",
  "refused",
  "timeout",
  "host-key-changed",
  "host-key-unverified",
  "auth-denied",
  "unresolved",
  "ssh-failed",
  "no-rove",
  "no-daemon",
  "bad-status",
  "handshake",
  "no-forwarding",
  "lost",
  "sandbox-silent",
])

export function reasonKey(reason: string | null | undefined): string | null {
  return reason && REASONS.has(reason) ? `machines.reason.${reason}` : null
}

const NEXT: ReadonlySet<string> = new Set([
  "bad-address",
  "refused",
  "timeout",
  "unresolved",
  "host-key-changed",
  "host-key-mismatch",
  "host-key-unverified",
  "auth-denied-here",
  "auth-denied-there",
  "auth-denied",
  "no-daemon",
  "no-forwarding",
])

export function nextKey({ reason, command }: ConnectFailure): string | null {
  const key = reason === "auth-denied" && command ? `${reason}-${command.on}` : reason
  return NEXT.has(key) ? `machines.next.${key}` : null
}

export function removalLines(tasks: readonly TaskRow[], alias: string): ReadonlyArray<readonly [string, number]> {
  const there = tasks.filter((task) => task.machine?.id === alias).length
  const files = tasks.filter((task) => task.workspaceOn === alias).length
  return [
    ["machines.removeBody", 0],
    ...(there > 0 ? [["machines.removeThere", there] as const] : []),
    ...(files > 0 ? [["machines.removeFiles", files] as const] : []),
  ]
}

export function tasksOfMachine(tasks: readonly TaskRow[], alias: string | null): TaskRow[] {
  return tasks.filter((task) => {
    if (task.routine || task.deleting || task.archived) return false
    return alias === null ? !task.machine : task.machine?.id === alias || task.workspaceOn === alias
  })
}

export function groupByState(
  tasks: readonly TaskRow[],
): Array<{ readonly state: RailState; readonly tasks: TaskRow[] }> {
  const groups = RAIL_STATES.map((state) => ({ state, tasks: [] as TaskRow[] }))
  for (const task of tasks) groups[RAIL_STATES.indexOf(stateOf(task))]?.tasks.push(task)
  return groups.filter((group) => group.tasks.length > 0)
}
