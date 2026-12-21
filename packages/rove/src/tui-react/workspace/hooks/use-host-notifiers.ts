import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { NotificationKind, NotificationsContext } from "../../context/notifications"
import type { WorktreeGoneEvent } from "./use-workspace-selection"

export interface HostNotifiers {
  readonly notifyError: (message: string, opts?: ToastOptions) => void
  readonly notifyInfo: (message: string, opts?: ToastOptions) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyWorktreeGone: (event: WorktreeGoneEvent) => void
}

export function useHostNotifiers(args: {
  readonly notif: NotificationsContext
  readonly t: (key: string, params?: Record<string, string | number>) => string
}): HostNotifiers {
  const { notif, t } = args
  const post = (kind: NotificationKind, title: string, opts?: ToastOptions): void => {
    notif.notify({ kind, taskId: "", tabId: "", title, ...opts })
  }
  return {
    notifyError: (message, opts) => post("error", message, opts),
    notifyInfo: (message, opts) => post("done", message, opts),
    notifyNeedsInput: (message) => post("needs_input", message),
    notifyWorktreeGone: (event) =>
      notif.notify({
        kind: "error",
        taskId: event.taskId,
        tabId: "",
        title: t("tasks.toast.worktreeGoneTitle", { title: event.title }),
        body: t("tasks.toast.worktreeGoneBody", { count: String(event.closed), branch: event.branch || "—" }),
      }),
  }
}
