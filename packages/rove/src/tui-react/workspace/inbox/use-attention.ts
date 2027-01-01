import type { AttentionInboxItem, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { sidebarProjectLabel } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { AlertWatch, type TaskAlert, silentAlert } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useRef } from "react"
import type { KVContext } from "../../context/kv"
import type { NotificationsContext } from "../../context/notifications"
import { activeTabIdFor, knownTaskTab, taskTabExists } from "../tabs/terminal-tabs-shared"
import { attentionInboxKey, isAttentionInboxItemAvailable, nextAttentionInboxTarget } from "./attention-inbox-core"

const CROSS_TASK_KEY = "notifications.crossTask.enabled"

function notifyTargetKey(taskId: string, tabId: string): string {
  return `${taskId}:${tabId}`
}

export type NotifyTarget = { readonly taskId: string; readonly tabId: string }

export function notifyTargetStates(
  engineState: ReadonlyMap<string, TaskEngineState>,
  engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>,
): { states: Map<string, string>; targets: Map<string, NotifyTarget> } {
  const states = new Map<string, string>()
  const targets = new Map<string, NotifyTarget>()
  for (const [taskId, es] of engineState) {
    const tabs = engineTabState?.get(taskId)
    const liveTabs = tabs ? [...tabs].filter(([, tabEs]) => tabEs.state !== "idle") : []
    if (liveTabs.length > 0) {
      for (const [tabId, tabEs] of liveTabs) {
        const key = notifyTargetKey(taskId, tabId)
        states.set(key, tabEs.state)
        targets.set(key, { taskId, tabId })
      }
      continue
    }
    const key = notifyTargetKey(taskId, "")
    states.set(key, es.state)
    targets.set(key, { taskId, tabId: "" })
  }
  return { states, targets }
}

export function useAttention(args: {
  tasks: readonly Task[]
  engineState: ReadonlyMap<string, TaskEngineState>
  engineTabState?: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>>
  inboxItems: readonly AttentionInboxItem[]
  selectedId: string | null
  kv: KVContext
  notif: NotificationsContext
  openAttention: (item: AttentionInboxItem) => void
  noTasksMessage: string
}): { jumpToNextAttention: () => void } {
  const { tasks, engineState, engineTabState, inboxItems, selectedId, kv, notif, openAttention, noTasksMessage } = args

  const watch = useRef<AlertWatch | null>(null)
  watch.current ??= new AlertWatch(0)

  useEffect(() => {
    const { states: next, targets } = notifyTargetStates(engineState, engineTabState)

    const asks = inboxItems.map((item) => {
      if (item.taskId === null) return item
      const exact = notifyTargetKey(item.taskId, item.tabId ?? "")
      const key = next.has(exact) ? exact : [...targets].find(([, target]) => target.taskId === item.taskId)?.[0]
      if (!key) {
        next.set(exact, "")
        targets.set(exact, { taskId: item.taskId, tabId: item.tabId ?? "" })
      }
      return {
        ...item,
        taskId: key ?? exact,
        episodeKey: attentionInboxKey(item),
        owed: item.detail?.gate?.undelivered === true,
        interrupted: item.detail?.interrupted,
      }
    })
    const enabled = kv.get(CROSS_TASK_KEY, true) !== false
    const repos = [...new Set(tasks.map((t) => t.repo))]
    const taskById = new Map<string, Task>(tasks.map((task) => [task.id, task]))
    const since = (key: string) => {
      const target = targets.get(key)
      return target && (engineTabState?.get(target.taskId)?.get(target.tabId) ?? engineState.get(target.taskId))?.at
    }
    const alertOwner = (alert: TaskAlert) => {
      const target = targets.get(alert.taskId)
      if (!enabled || !target || target.taskId === selectedId) return
      const task = taskById.get(target.taskId)
      if (task?.archived === true || task?.deletion) return
      const project = task ? sidebarProjectLabel(task.repo, repos) : ""
      const tab = target.tabId ? knownTaskTab(kv, target.taskId, target.tabId) : undefined
      const tabLabel = tab ? tabTitleStable(tab, task?.vendor ?? DEFAULT_TASK_VENDOR) : ""
      notif.notify({
        kind: alert.kind,
        taskId: target.taskId,
        tabId: target.tabId,
        title: task?.title ?? target.taskId,
        body: tabLabel ? `${project} › ${tabLabel}` : project || undefined,
        silent: silentAlert(alert, task?.dispatcher !== undefined),
        turnEnd: true,
      })
    }
    watch.current?.next(next, asks, alertOwner, undefined, since)
  }, [engineState, engineTabState, inboxItems, selectedId, tasks, kv, notif])

  function jumpToNextAttention(): void {
    const order = tasks.filter((t) => !t.deletion).map((t) => t.id)
    const target = nextAttentionInboxTarget(
      inboxItems,
      order,
      {
        taskId: selectedId,
        tabId: selectedId ? activeTabIdFor(selectedId) : null,
      },
      (item) =>
        isAttentionInboxItemAvailable(
          item,
          tasks.find((task) => task.id === item.taskId),
          (tabId) => (item.taskId === null ? undefined : taskTabExists(kv, item.taskId, tabId)),
        ),
    )
    if (!target) {
      notif.notify({ kind: "done", taskId: selectedId ?? "", tabId: "", title: noTasksMessage })
      return
    }
    openAttention(target)
  }

  return { jumpToNextAttention }
}
