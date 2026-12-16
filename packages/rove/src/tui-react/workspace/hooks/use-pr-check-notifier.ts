import { checkResolutionNotify } from "@sma1lboy/rove-core/monitor/pr-status.ts"
import { rollupPr } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { PRCheckState, Task } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useRef } from "react"
import type { NotificationsContext } from "../../context/notifications"
import { useT } from "../../i18n"
import { useLatest } from "../../lib/use-latest"

export function usePrCheckNotifier(args: {
  readonly tasks: readonly Task[]
  readonly notif: NotificationsContext
}): void {
  const notif = useLatest(args.notif)
  const t = useLatest(useT())
  const prev = useRef<ReadonlyMap<string, PRCheckState>>(new Map())
  useEffect(() => {
    const next = new Map<string, PRCheckState>()
    for (const task of args.tasks) {
      const pr = rollupPr(task)
      const state = pr?.checkState
      if (state === undefined) continue
      next.set(task.id, state)
      const landed = checkResolutionNotify(prev.current.get(task.id), state)
      if (!landed) continue
      notif.current.notify({
        kind: landed === "passing" ? "done" : "error",
        taskId: task.id,
        tabId: "",
        title: t.current(landed === "passing" ? "tasks.toast.checksPassingTitle" : "tasks.toast.checksFailingTitle", {
          title: task.title,
        }),
        body: t.current("tasks.toast.checksResolvedBody", {
          pr: pr?.number === undefined ? "—" : `#${pr.number}`,
          branch: task.branch || "—",
        }),
      })
    }
    prev.current = next
  }, [args.tasks])
}
