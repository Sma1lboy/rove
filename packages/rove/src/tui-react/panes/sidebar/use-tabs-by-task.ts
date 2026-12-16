import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { conversationTitle, tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import { tabPtyKeyFor } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useMemo, useState } from "react"
import type { TreeTab } from "../../../tui/panes/sidebar/tree-core"
import { tabRowId } from "../../../tui/panes/sidebar/tree-core"
import { isRecentlyClosedPtyKey } from "../../../tui/workspace/closed-tab-suppress"
import { getDefaultLiveEngines } from "../../../tui/workspace/live-engine"
import { useAccessor } from "../../lib/use-accessor"
import { adoptTaskTabs } from "../../workspace/tabs/terminal-tabs-adopt"
import { knownTaskTabs, tabsRevision } from "../../workspace/tabs/terminal-tabs-shared"
import { filterKnownOrphanTabs, orphanTabsByTask } from "./orphan-tabs"
import { useHostSessions } from "./use-host-sessions"

export interface TabsByTaskOpts {
  readonly tasks: readonly Task[]
  readonly kv: TabsSnapshotKv | null
}

export function useTabsByTask(opts: TabsByTaskOpts): ReadonlyMap<string, readonly TreeTab[]> {
  const { tasks, kv } = opts

  const liveEngines = getDefaultLiveEngines()
  const [liveTick, setLiveTick] = useState(0)
  useEffect(() => liveEngines.subscribe(() => setLiveTick((tick) => tick + 1)), [liveEngines])

  const hostSessions = useHostSessions()
  const tabsRev = useAccessor(tabsRevision)

  useEffect(() => {
    const pids = new Map<string, number>()
    for (const session of hostSessions) {
      if (session.alive !== false && typeof session.pid === "number" && session.pid > 0) {
        pids.set(session.key, session.pid)
      }
    }
    liveEngines.setAuxPids(pids)
    return () => liveEngines.setAuxPids(new Map())
  }, [hostSessions, liveEngines])

  const liveTitles = useMemo<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>()
    for (const session of hostSessions) {
      const title = session.title?.trim()
      if (title) map.set(session.key, title)
    }
    return map
  }, [hostSessions])

  const snapshotTabs = useMemo<ReadonlyMap<string, readonly TreeTab[]>>(() => {
    void liveTick
    void tabsRev
    const map = new Map<string, readonly TreeTab[]>()
    for (const task of tasks) {
      const known = knownTaskTabs(kv, task.id)
      if (!known) continue
      const vendor = task.vendor ?? DEFAULT_TASK_VENDOR
      map.set(
        task.id,
        known.tabs.map((tab) => {
          const ptyKey = tabPtyKeyFor(task.id, tab)
          const probed = liveEngines.resolve(ptyKey)
          const live = probed === undefined ? tab.liveVendor : probed
          const title = conversationTitle(tab, vendor, liveTitles.get(ptyKey))
          return {
            id: tab.id,
            label: tabTitleStable(tab, vendor, live, liveTitles.get(ptyKey)),
            ...(title ? { title } : {}),
            active: tab.id === known.activeId,
            engine: tab.kind === "engine" || (live ?? null) !== null,
            liveVendor: live ?? null,
          }
        }),
      )
    }
    return map
  }, [tasks, kv, liveEngines, liveTick, tabsRev, liveTitles])

  const orphansByTask = useMemo<ReadonlyMap<string, readonly TreeTab[]>>(() => {
    const registered = new Set<string>()
    for (const [taskId, tabs] of snapshotTabs) for (const tab of tabs) registered.add(tabRowId(taskId, tab.id))
    for (const task of tasks) if (task.ptyAlias) registered.add(tabRowId(task.ptyAlias.taskId, task.ptyAlias.tabId))
    const sessions = hostSessions.filter((session) => !isRecentlyClosedPtyKey(session.key))
    return filterKnownOrphanTabs(tasks, orphanTabsByTask(sessions, registered))
  }, [snapshotTabs, hostSessions, tasks])

  useEffect(() => {
    if (!kv) return
    for (const [taskId, orphans] of orphansByTask) {
      adoptTaskTabs(
        kv,
        taskId,
        orphans.map((tab) => tab.id),
      )
    }
  }, [orphansByTask, kv])

  const tabsByTask = useMemo<ReadonlyMap<string, readonly TreeTab[]>>(() => {
    if (orphansByTask.size === 0) return snapshotTabs
    const map = new Map<string, readonly TreeTab[]>(snapshotTabs)
    for (const [taskId, orphans] of orphansByTask) {
      const existing = map.get(taskId)
      map.set(taskId, existing ? [...existing, ...orphans.map((tab) => ({ ...tab, active: false }))] : orphans)
    }
    return map
  }, [snapshotTabs, orphansByTask])

  return tabsByTask
}
