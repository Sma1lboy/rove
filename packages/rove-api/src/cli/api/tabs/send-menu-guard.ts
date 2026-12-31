import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { questionHint } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { AT_MENU } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import { ApiError } from "../verbs/types.ts"
import type { ActivityView } from "./activity-view.ts"

interface MenuCheck {
  readonly waiting: string[] | null
  readonly settleMs: number
}

async function checkMenu(
  daemon: DaemonRpc,
  taskId: string,
  tab: string | undefined,
  fallback: ActivityView | null,
): Promise<MenuCheck> {
  try {
    const reply = await daemon.request<{ awaiting: string[]; settleMs: number }>("send.check", {
      taskId,
      ...(tab ? { tabId: tab } : {}),
    })
    return { waiting: reply.awaiting.length > 0 ? reply.awaiting : null, settleMs: reply.settleMs }
  } catch {}
  let tabs: RowStatusPayload["tasks"][string]["tabs"] | undefined
  try {
    tabs = (await daemon.request<RowStatusPayload>("status.list")).tasks[taskId]?.tabs
  } catch {
    return { waiting: fallback?.state === "permission_needed" ? (tab ? [tab] : []) : null, settleMs: 0 }
  }
  const waiting = Object.entries(tabs ?? {})
    .filter(([id, s]) => s.kind === "needs-input" && !s.pane && (tab === undefined || id === tab))
    .map(([id]) => id)
  return { waiting: waiting.length > 0 ? waiting : null, settleMs: 0 }
}

export async function tabsAwaitingChoice(
  daemon: DaemonRpc,
  taskId: string,
  tab: string | undefined,
  fallback: ActivityView | null,
): Promise<string[] | null> {
  let check = await checkMenu(daemon, taskId, tab, fallback)
  if (check.waiting === null && check.settleMs > 0) {
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, check.settleMs)
    await promise
    check = await checkMenu(daemon, taskId, tab, fallback)
  }
  return check.waiting
}

export function awaitingChoiceError(taskId: string, tabs: readonly string[], option?: string): ApiError {
  const where = tabs.length > 0 ? ` (${tabs.join(", ")})` : ""
  return new ApiError(
    `not sent: task ${taskId}${where} is showing an approval or question menu (or came to rest straight from one); a paste would land in it and Enter would confirm the highlighted option${option ? `, "${option}"` : ""}`,
    AT_MENU,
    {
      taskId,
      ...(tabs.length > 0 ? { tabIds: tabs } : {}),
      ...(option ? { needs: option } : {}),
      hint: `answer the menu with keys in the task's terminal (the TUI, or the web page's keys), then send again; read the menu with read-output --source terminal. ${questionHint(taskId, tabs.length === 1 ? tabs[0] : undefined)}`,
      nextCommandArgs: ["api", "read-output", "--task-id", taskId, "--source", "terminal"],
    },
  )
}
