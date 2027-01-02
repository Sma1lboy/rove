import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"
import { headlessLiveDir, resolveDaemonHomeDir } from "../infra/paths.ts"
import { OWNER_BACK, isReminder } from "./automation-event-contracts.ts"
import { dispatchAutomationEvent } from "./automation-events.ts"
import type { RunnerDeps } from "./automation-runner.ts"

export function chatMovedAt(taskId: string, tabId: string, homeDir?: string): number | undefined {
  try {
    const path = join(headlessLiveDir(homeDir), `${taskId}.${tabId}.json`)
    const live = JSON.parse(readFileSync(path, "utf8")) as { working?: boolean; movedAt?: number }
    return live.working !== true && typeof live.movedAt === "number" ? live.movedAt : statSync(path).mtimeMs
  } catch {
    return undefined
  }
}

export const OWNER_AWAY_MS = 2 * 60 * 60_000

export const LONG_AWAY_MS = 4 * 60 * 60_000

type OwnerTime = "owner-active" | "owner-back"

const pathOf = (time: OwnerTime, homeDir?: string): string =>
  join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, time)

function readTime(time: OwnerTime, homeDir?: string): number | null {
  try {
    const at = Date.parse(readFileSync(pathOf(time, homeDir), "utf8").trim())
    return Number.isFinite(at) ? at : null
  } catch {
    return null
  }
}

export const ownerActiveAt = (homeDir?: string): number | null => readTime("owner-active", homeDir)
export const ownerBackAt = (homeDir?: string): number | null => readTime("owner-back", homeDir)

export function markOwnerActive(homeDir: string | undefined, now: number): { back: boolean; last: number | null } {
  const last = ownerActiveAt(homeDir)
  const write = (time: OwnerTime) =>
    writeTextAtomicSync(pathOf(time, homeDir), `${new Date(now).toISOString()}\n`, 0o600)
  if (last !== null && now - last >= LONG_AWAY_MS) write("owner-back")
  if (last === null || now > last) write("owner-active")
  return { back: last !== null && now - last >= OWNER_AWAY_MS, last }
}

export const missedWhileAway = (store: Pick<RunnerDeps["store"], "list" | "runsFor">, last: number | null) =>
  store.list().filter((a) => {
    const run = a.enabled && isReminder(a) ? store.runsFor(a.id, 1)[0] : undefined
    return (
      last !== null &&
      run?.trigger === "scheduled" &&
      (run.status === "skipped_precheck" || run.status === "skipped_missed") &&
      Date.parse(run.at) > last
    )
  })

export async function dispatchOwnerBack(
  deps: RunnerDeps,
  movedAt: (taskId: string, tabId: string) => number | undefined,
  { back, last }: { readonly back: boolean; readonly last: number | null },
): Promise<string | null> {
  const now = (deps.now ?? Date.now)()
  const ranAt = (a: { target?: { taskId: string; tabId: string } }) =>
    (a.target && movedAt(a.target.taskId, a.target.tabId)) ?? 0
  const missed = new Set(missedWhileAway(deps.store, last).map((a) => a.id))
  const ready = deps.store
    .list()
    .filter((a) => missed.has(a.id) || (back && now - ranAt(a) >= OWNER_AWAY_MS))
    .sort((a, b) => ranAt(b) - ranAt(a))
  let spoke: string | null = null
  for (const automation of ready) {
    if (automation.target && spoke) continue
    const [run] = await dispatchAutomationEvent(
      deps,
      { kind: "local", name: OWNER_BACK, summary: "the owner is back in Rove" },
      { automationId: automation.id },
    )
    if (automation.target && run?.status === "dispatched") spoke = automation.id
  }
  return spoke
}
