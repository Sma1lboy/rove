import type { DaemonOrchestrator, DaemonTask, TaskPtyAlias } from "../contracts/contracts.ts"
import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { aliasKey } from "../pty/pty-alias.ts"
import { carriedTabFields, stringField } from "../stores/engine-tab-migration.ts"
import type { HostSession } from "../stores/engine-tab-migration.ts"
import { ownEngineTabs } from "../stores/engine-tabs.ts"
import type { TabsStore } from "../stores/tabs-store.ts"
import { resolvePtyOwner } from "../worktree/cwd-task.ts"

const RELEASED_OWNER_TTL_MS = 10 * 60_000

export interface AliasKeeperDeps {
  readonly orch: Pick<DaemonOrchestrator, "listTasks" | "setPtyAlias">
  readonly tabs: Pick<TabsStore, "get" | "apply">
  readonly log?: (line: string) => void
  readonly now?: () => number
}

export class AliasKeeper {
  private readonly lastSession = new Map<string, string>()
  private readonly released = new Map<string, { readonly childId: string; readonly at: number }>()
  private running = false

  constructor(private readonly deps: AliasKeeperDeps) {}

  ownerOf(taskId: string, tabId: string, at?: number): string {
    const live = resolvePtyOwner(this.deps.orch.listTasks(), taskId, tabId)
    if (live !== taskId || at === undefined) return live
    const released = this.released.get(`${taskId}::${tabId}`)
    return released && at <= released.at ? released.childId : live
  }

  private remember(key: string, childId: string): void {
    const now = (this.deps.now ?? Date.now)()
    for (const [other, entry] of this.released) if (now - entry.at > RELEASED_OWNER_TTL_MS) this.released.delete(other)
    this.released.set(key, { childId, at: now })
  }

  async reconcile(sessions: readonly HostSession[]): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      for (const task of this.deps.orch.listTasks()) {
        const alias = task.ptyAlias
        if (!alias || task.deletion) continue
        const aliasTab = this.deps.tabs.get(task.id).state?.tabs.find((row) => row.id === alias.tabId)
        const seen = stringField(aliasTab?.sessionId)
        if (seen) this.lastSession.set(task.id, seen)
        const session = sessions.find((s) => s.key === aliasKey(alias))
        if (session?.alive && !session.restored) continue
        await this.release(task, alias).catch((err) => logDaemonError("alias-release", err))
      }
    } finally {
      this.running = false
    }
  }

  private async release(task: DaemonTask, alias: TaskPtyAlias): Promise<void> {
    const { orch, tabs } = this.deps
    const log = this.deps.log ?? ((line: string) => logDaemonInfo("tabs-migration", line))
    const state = tabs.get(task.id).state
    const aliasTab = state?.tabs.find((row) => row.id === alias.tabId)
    const sessionId = stringField(aliasTab?.sessionId) ?? this.lastSession.get(task.id)
    this.remember(aliasKey(alias), task.id)
    await orch.setPtyAlias(task.id, null)
    this.lastSession.delete(task.id)
    log(`child ${task.id} left PTY ${aliasKey(alias)}; its next open resumes in ${task.id}::tab-1`)

    const row = {
      ...(aliasTab ? carriedTabFields(aliasTab) : {}),
      ...(sessionId || aliasTab?.spawned === true ? { ...(sessionId ? { sessionId } : {}), spawned: true } : {}),
      kind: "engine",
      id: "tab-1",
    }
    if (!aliasTab) {
      if (sessionId && ownEngineTabs(state?.tabs ?? []).length === 0) tabs.apply(task.id, [{ op: "open", row }])
      return
    }
    tabs.apply(task.id, [
      { op: "open", row, after: aliasTab.id },
      { op: "close", id: aliasTab.id },
      ...(state?.activeId === aliasTab.id ? [{ op: "focus" as const, id: "tab-1" }] : []),
    ])
  }
}
