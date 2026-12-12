import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { useState } from "react"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { chatSidebar, setChatMode, useChatMode } from "./chat-mode.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useCopy } from "./pages-kit.ts"
import { narrowView, panelExpanded } from "./panel-layout.ts"
import { showPanel } from "./panel-state.ts"
import { deliveryBot, deliveryTab } from "./routines-data.ts"
import { page } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Swap } from "./ui/motion.tsx"

export function RoutineDelivery({ model, routine, bot }: { model: AppModel; routine: Automation; bot: TaskRow }) {
  const { common } = useCopy()
  const chat = useChatMode(bot.id, true)
  const [state, setState] = useState<"ready" | "loading" | "missing">("ready")
  const open = async (button: HTMLButtonElement) => {
    setState("loading")
    const reply = await model.client.request<{ tabs: TabRow[] }>("task.tabs", { taskId: bot.id }).catch(() => null)
    if (!button.isConnected || page.get() !== "routines") return
    const tabId = reply && deliveryTab(reply.tabs, routine.target?.tabId)
    if (!tabId || !deliveryBot(routine, model.tasks.get()?.tasks ?? [])) {
      setState("missing")
      return
    }
    page.set(null)
    model.select(bot.id, tabId)
    if (chatSidebar.get()) showPanel(bot.id, "chat")
    else {
      if (!chat) setChatMode(bot.id, true)
      panelExpanded.set(false)
      narrowView.set("terminal")
    }
  }
  return (
    <div className="flex min-w-0 flex-col items-start w-narrow:px-3">
      <Button
        variant="link"
        hit="none"
        className="inline-flex max-w-full items-center gap-1.5 text-left w-narrow:min-h-11 transition-transform duration-150 motion-reduce:transition-none active:scale-97 motion-reduce:active:scale-none"
        disabled={state === "loading"}
        onClick={(e) => void open(e.currentTarget)}
      >
        <Swap on={state} className="truncate">
          {state === "loading" ? common.loading : t("pages.openDeliveryBot", { name: bot.label })}
        </Swap>
        <Chevron right />
      </Button>
      {state === "missing" && (
        <span role="alert" className="text-meta text-warning wrap-anywhere">
          {t("pages.deliveryUnavailable")}
        </span>
      )}
    </div>
  )
}
