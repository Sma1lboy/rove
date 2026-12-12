import { IconMoodSmile } from "@tabler/icons-react"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { BotPanel } from "./bot-panel.tsx"
import { unreadBotChats } from "./bot-replies.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { narrowView } from "./panel-layout.ts"
import { useStore } from "./store.ts"
import { BOT_AVATAR_ROW, BOT_SHEET } from "./ui/bot.ts"
import { Swap } from "./ui/motion.tsx"
import { CountBadge, GlassButton } from "./ui/nav-button.tsx"
import { Sheet } from "./ui/sheet.tsx"
import { NARROW_VIEW_ICON } from "./ui/shell.ts"

export function PhoneBotButton({ model, task }: { model: AppModel; task: TaskRow }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <NextBotReply model={model} />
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

function NextBotReply({ model }: { model: AppModel }) {
  useLocale()
  const pressed = useRef<string | null>(null)
  const { next, count } = unreadBotChats(useStore(model.tasks), useStore(model.tabs), useStore(model.selection))
  if (!next) return null
  const { bot, tabId } = next
  const target = `${bot.id}::${tabId}`
  return (
    <GlassButton
      size="labeled"
      kind="bot-reply"
      label={t("bots.nextUnread", { name: bot.label, count })}
      onPointerDown={() => {
        pressed.current = target
      }}
      onClick={(event) => {
        if (event.detail > 0 && pressed.current !== target) return
        const latest = unreadBotChats(model.tasks.get(), model.tabs.get(), model.selection.get()).next
        if (latest?.bot.id !== bot.id || latest.tabId !== tabId) return
        model.select(bot.id, tabId)
        narrowView.set("terminal")
      }}
    >
      <Swap on={bot.id} className="flex min-w-0 max-w-full items-center gap-1.5">
        <BotAvatar task={bot} className={BOT_AVATAR_ROW} />
        <span className="truncate text-meta">{bot.label}</span>
      </Swap>
      <CountBadge count={count} />
    </GlassButton>
  )
}
