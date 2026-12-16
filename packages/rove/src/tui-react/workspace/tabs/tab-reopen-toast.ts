import type { TabsSnapshotKv } from "@sma1lboy/rove-client/tabs/terminal-tabs-persist.ts"
import { canReopenClosedTab } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { NotificationsContext } from "../../context/notifications"
import { reopenClosedTaskTab } from "./terminal-tabs-close"

export interface ReopenToastDeps {
  readonly notif: Pick<NotificationsContext, "notify">
  readonly t: (key: string, params?: Record<string, string | number>) => string
  readonly kv: TabsSnapshotKv | null
  readonly taskId: string
  readonly vendor: VendorId
}

export function offerReopenClosedTab(deps: ReopenToastDeps, closed: TerminalTab, index: number): void {
  if (!canReopenClosedTab(closed, deps.vendor)) return
  const { taskId } = deps
  deps.notif.notify({
    kind: "done",
    taskId: "",
    tabId: "",
    silent: true,
    title: deps.t("terminal.tab.closed", { title: tabTitleStable(closed, deps.vendor) }),
    key: `tab-closed:${taskId}`,
    action: {
      label: deps.t("terminal.tab.undoClose"),
      onPress: () => {
        if (!reopenClosedTaskTab(deps.kv, taskId, closed, index)) {
          deps.notif.notify({ kind: "error", taskId, tabId: "", title: deps.t("terminal.tab.reopenFailed") })
        }
      },
    },
  })
}
