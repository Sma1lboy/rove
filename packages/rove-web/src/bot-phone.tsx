import { IconMoodSmile } from "@tabler/icons-react"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "./bot-panel.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { BOT_SHEET } from "./ui/bot.ts"
import { GlassButton } from "./ui/nav-button.tsx"
import { Sheet } from "./ui/sheet.tsx"
import { NARROW_VIEW_ICON } from "./ui/shell.ts"

export function PhoneBotButton({ model, task }: { model: AppModel; task: TaskRow }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <GlassButton size="nav" kind="bot" label={t("bots.panel")} onClick={() => setOpen(true)}>
        <IconMoodSmile className={NARROW_VIEW_ICON} aria-hidden="true" />
      </GlassButton>
      {open && (
        <Sheet label={t("bots.panel")} onClose={() => setOpen(false)}>
          {() => (
            <div className={BOT_SHEET}>
              <BotPanel model={model} task={task} />
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}
