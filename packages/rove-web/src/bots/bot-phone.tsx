import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { dialog } from "../ui.ts"
import { BOT_AVATAR_ROW, BOT_SHEET } from "../ui/bot.ts"
import { Icon } from "../ui/icon.tsx"
import { CountBadge, GlassButton } from "../ui/nav-button.tsx"
import { Sheet } from "../ui/sheet.tsx"
import { inviteBot } from "./bot-group-dialog.tsx"
import { canGroup } from "./bot-groups.ts"
import { BotPanel } from "./bot-panel.tsx"
import { nextBotReply } from "./bot-replies.ts"

export function PhoneBotButton({ model, task }: { model: AppModel; task: TaskRow }) {
  const [open, setOpen] = useState(false)
  const dialogOpen = useStore(dialog) !== null
  return (
    <>
      <NextBotReply model={model} />
      {canGroup(task) && (
        <GlassButton kind="bot-group" label={t("bots.addToGroup")} onClick={() => inviteBot(model, task)}>
          <Icon name="users-plus" size="lg" />
        </GlassButton>
      )}
      <GlassButton kind="bot" label={t("bots.panel")} onClick={() => setOpen(true)}>
        <Icon name="mood-smile" size="lg" />
      </GlassButton>
      {open && !dialogOpen && (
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

function NextBotReply({ model }: { model: AppModel }) {
  const next = nextBotReply(useStore(model.tasks), useStore(model.tabs), useStore(model.selection))
  if (!next) return null
  const { bot, tabId, count } = next
  return (
    <GlassButton
      kind="bot-reply"
      label={t("bots.nextUnread", { name: bot.label, count })}
      onClick={() => model.select(bot.id, tabId)}
    >
      <BotAvatar task={bot} className={BOT_AVATAR_ROW} />
      <CountBadge count={count} />
    </GlassButton>
  )
}
