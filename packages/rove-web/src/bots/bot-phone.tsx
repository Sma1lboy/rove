import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CountBadge } from "@sma1lboy/rove-ui/count-badge.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ICONS } from "../panels/panel-icons.ts"
import { type NarrowView, narrowView } from "../panels/panel-layout.ts"
import { showNarrowView } from "../rail/rail-chrome.tsx"
import { pinItems } from "../spaces/pinned/pin-menu.ts"
import { spacesOf } from "../spaces/space-list.ts"
import { useStore } from "../store.ts"
import { type MenuItem, dialog, menu } from "../ui.ts"
import {
  BOT_AVATAR_ROW,
  BOT_SHEET,
  BOT_TOP,
  BOT_TOP_DISC,
  BOT_TOP_FACE,
  BOT_TOP_NAME,
  BOT_TOP_PHOTO,
} from "../ui/chat/bot.ts"
import { BotPanel } from "./bot-panel.tsx"
import { nextBotReply } from "./bot-replies.ts"
import { botMood, botNeedsCount, botStateLabel, poseOf } from "./bots.ts"
import { mainChatOf, startConversation } from "./conversations/conversations.ts"

export function PhoneBotHead(props: { model: AppModel; task: TaskRow; title?: string | undefined }) {
  const { model, title } = props
  const [open, setOpen] = useState(false)
  const dialogOpen = useStore(dialog) !== null
  const payload = useStore(model.tasks)
  const task = mainChatOf(payload?.tasks ?? [], props.task) ?? props.task
  const asks = title ? 0 : botNeedsCount(task, payload?.tasks ?? [], payload?.gates)
  const mood = title ? "idle" : botMood(task, asks)
  const state = botStateLabel(task, asks)
  return (
    <>
      <Button
        variant="row"
        className={BOT_TOP}
        aria-label={t(state ? "bots.headOpenState" : "bots.headOpen", { name: task.label, state })}
        aria-haspopup="dialog"
        data-bot-head=""
        data-mood={mood}
        onClick={() => setOpen(true)}
      >
        <span className={BOT_TOP_DISC}>
          <BotAvatar
            task={task}
            action={poseOf(task, mood)}
            className={BOT_TOP_FACE}
            photoClass={BOT_TOP_PHOTO}
            followEyes
          />
        </span>
        <span className={BOT_TOP_NAME}>{title ?? task.label}</span>
      </Button>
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

export function phoneBotItems(model: AppModel, task: TaskRow, tabId: string | null, view: NarrowView): MenuItem[] {
  return [
    ...(task.machine ? [] : [{ label: t("bots.newConversation"), run: () => startConversation(model, task) }]),
    ...(view === "browser"
      ? []
      : [{ label: t("panel.browser"), run: () => showNarrowView(task.id, tabId, "browser") }]),
    ...pinItems(model, task),
  ]
}

export function PhoneBotButton({ model, task }: { model: AppModel; task: TaskRow }) {
  const { tabId } = useStore(model.selection)
  const view = useStore(narrowView)
  const next = nextBotReply(useStore(model.tasks), useStore(model.tabs), useStore(model.selection))
  useStore(spacesOf(model.client))
  return (
    <>
      {next && <NextBotReply model={model} next={next} />}
      {view !== "files" && (
        <GlassButton kind="bot-files" label={t("panel.files")} onClick={() => showNarrowView(task.id, tabId, "files")}>
          <Icon name={ICONS.files} size="lg" />
        </GlassButton>
      )}
      <GlassButton
        kind="bot-more"
        label={t("menu.more")}
        onClick={() => menu.set({ x: 0, y: 0, items: phoneBotItems(model, task, tabId, view), fromKeyboard: true })}
      >
        <Icon name="more" size="lg" />
      </GlassButton>
    </>
  )
}

function NextBotReply({ model, next }: { model: AppModel; next: NonNullable<ReturnType<typeof nextBotReply>> }) {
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
