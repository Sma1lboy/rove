import { IconMoodSmile } from "@tabler/icons-react"
import { useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { BotPanel } from "./bot-panel.tsx"
import { botChatShortcut } from "./bot-replies.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel, Selection } from "./model.ts"
import { narrowView } from "./panel-layout.ts"
import { useStore } from "./store.ts"
import { draftKey, getDraft, subscribeDrafts } from "./term-drafts.ts"
import { BOT_AVATAR_ROW, BOT_SHEET } from "./ui/bot.ts"
import { Mark } from "./ui/glyph.tsx"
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

function withDraft(place: Selection | null) {
  return place?.taskId && place.tabId && getDraft(draftKey(place.taskId, place.tabId)).trim() ? place : null
}

function NextBotReply({ model }: { model: AppModel }) {
  useLocale()
  const pressed = useRef<string | null>(null)
  const [origin, setOrigin] = useState<Selection | null>(null)
  const readOrigin = () => withDraft(origin)
  const interrupted = useSyncExternalStore(subscribeDrafts, readOrigin, readOrigin)
  const current = useStore(model.selection)
  const { next, count } = botChatShortcut(useStore(model.tasks), useStore(model.tabs), current, interrupted)
  if (!next) return null
  const { bot, tabId } = next
  const target = `${count ? "unread" : "draft"}:${bot.id}::${tabId}`
  return (
    <GlassButton
      size="labeled"
      kind={count ? "bot-reply" : "bot-draft"}
      label={t(count ? "bots.nextUnread" : "bots.returnToDraft", { name: bot.label, count })}
      onPointerDown={() => {
        pressed.current = target
      }}
      onClick={(event) => {
        if (event.detail > 0 && pressed.current !== target) return
        const latest = botChatShortcut(model.tasks.get(), model.tabs.get(), model.selection.get(), readOrigin())
        if (latest.next?.bot.id !== bot.id || latest.next.tabId !== tabId || !!latest.count !== !!count) return
        if (!count || (origin?.taskId === bot.id && origin.tabId === tabId)) setOrigin(null)
        else if (!interrupted) setOrigin(withDraft(current))
        model.select(bot.id, tabId)
        narrowView.set("terminal")
      }}
    >
      <Swap on={target} className="flex min-w-0 max-w-full items-center gap-1.5">
        {count ? <BotAvatar task={bot} className={BOT_AVATAR_ROW} /> : <Mark is="jump" />}
        <span className="truncate text-meta">{count ? bot.label : t("bots.draftOf", { name: bot.label })}</span>
      </Swap>
      {count > 0 && <CountBadge count={count} />}
    </GlassButton>
  )
}
