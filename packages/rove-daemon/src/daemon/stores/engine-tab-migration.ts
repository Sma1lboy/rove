import { lineageRootId, taskCwd, workspaceOwnerId } from "../../task-tree.ts"
import type { DaemonOrchestrator, DaemonTask } from "../contracts/contracts.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { canonicalEngineTab, ownEngineTabs } from "./engine-tabs.ts"
import type { SharedTabs, TabRow } from "./tabs-ops.ts"
import type { TabsStore } from "./tabs-store.ts"

export interface HostSession {
  readonly key: string
  readonly alive: boolean
  readonly restored?: boolean
}

export interface MigrationDeps {
  readonly orch: Pick<DaemonOrchestrator, "listTasks" | "createMigratedChild">
  readonly tabs: Pick<TabsStore, "get" | "apply">
  readonly log?: (line: string) => void
}

export interface MigrationReport {
  readonly aliased: number
  readonly resumable: number
  readonly dropped: number
}

const CARRIED = ["title", "autoTitle", "lastTitle", "vendor", "engineCommand", "sessionId"] as const

export const stringField = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

export function carriedTabFields(tab: TabRow): Record<string, unknown> {
  return Object.fromEntries(CARRIED.flatMap((key) => (tab[key] === undefined ? [] : [[key, tab[key]]])))
}

export async function migrateEngineTabs(
  deps: MigrationDeps,
  sessions: readonly HostSession[] | null,
): Promise<MigrationReport> {
  const log = deps.log ?? ((line) => logDaemonInfo("tabs-migration", line))
  const report = { aliased: 0, resumable: 0, dropped: 0 }
  if (sessions === null) {
    log("PTY host unreadable; engine-tab migration deferred to the next boot")
    return report
  }

  for (const task of deps.orch.listTasks()) {
    const state = deps.tabs.get(task.id).state
    if (!state || task.deletion) continue
    const canonical = canonicalEngineTab(state.tabs)
    const moved: string[] = []
    for (const tab of ownEngineTabs(state.tabs)) {
      if (tab === canonical) continue
      try {
        const outcome = await migrateTab(deps, task, tab, sessions, log)
        report[outcome] += 1
        moved.push(tab.id)
      } catch (err) {
        log(`task ${task.id} tab ${tab.id} not migrated: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (moved.length === 0) continue
    deps.tabs.apply(task.id, [
      ...moved.map((id) => ({ op: "close" as const, id })),
      ...(canonical && state.activeId && moved.includes(state.activeId)
        ? [{ op: "focus" as const, id: canonical.id }]
        : []),
    ])
  }
  return report
}

async function migrateTab(
  deps: MigrationDeps,
  task: DaemonTask,
  tab: TabRow,
  sessions: readonly HostSession[],
  log: (line: string) => void,
): Promise<keyof MigrationReport> {
  const session = sessions.find((s) => s.key === `${task.id}::${tab.id}`)
  const live = session?.alive === true && session.restored !== true
  const sessionId = stringField(tab.sessionId)
  if (!live && !sessionId && tab.spawned !== true) {
    log(`task ${task.id} tab ${tab.id} dropped: no live PTY, no session and no transcript`)
    return "dropped"
  }

  const alias = live ? { taskId: task.id, tabId: tab.id } : undefined
  const vendor = stringField(tab.vendor)
  const command = stringField(tab.engineCommand)
  const title = stringField(tab.title) ?? stringField(tab.lastTitle) ?? stringField(tab.autoTitle) ?? ""
  const tasks = deps.orch.listTasks()
  const root = lineageRootId(tasks, task.id)
  const owner = workspaceOwnerId(task)
  const existing = tasks.find((t) => {
    if (t.parentTaskId !== root) return false
    if (alias) return t.ptyAlias?.taskId === alias.taskId && t.ptyAlias.tabId === alias.tabId
    if (t.sharesWorkspaceOf !== owner) return false
    const tabs = deps.tabs.get(t.id).state?.tabs ?? []
    if (sessionId && tabs.some((row) => row.sessionId === sessionId)) return true
    return (
      !t.ptyAlias && tabs.length === 0 && (title === "" || t.title === title) && t.vendor === (vendor ?? task.vendor)
    )
  })
  const child =
    existing ??
    (await deps.orch.createMigratedChild({
      parentTaskId: task.id,
      title,
      ...(vendor ? { vendor } : {}),
      ...(command ? { command } : {}),
      ...(alias ? { ptyAlias: alias } : {}),
    }))

  const row: TabRow = alias
    ? {
        ...carriedTabFields(tab),
        id: tab.id,
        ordinal: tab.ordinal,
        kind: "engine",
        spawned: true,
        ptyTask: { id: task.id, worktree: taskCwd(task), tabId: tab.id },
        ...(tab.splitTree ? { splitTree: tab.splitTree } : {}),
      }
    : {
        ...carriedTabFields(tab),
        id: "tab-1",
        ordinal: 1,
        kind: "engine",
        ...(tab.spawned === undefined ? {} : { spawned: tab.spawned }),
      }
  const state: SharedTabs = { tabs: [row], nextOrdinal: row.ordinal + 1, activeId: row.id }
  deps.tabs.apply(child.id, [{ op: "seed", state }])
  log(
    alias
      ? `task ${task.id} tab ${tab.id} → child ${child.id}, still running in its PTY`
      : `task ${task.id} tab ${tab.id} → child ${child.id}, resumes ${sessionId ? `session ${sessionId}` : "its transcript"}`,
  )
  return alias ? "aliased" : "resumable"
}
