import { t } from "../i18n/index.ts"
import { BOT_ASKS_LINK } from "../ui/chat/bot.ts"

export function BotAsks(props: { label: string; className: string; onOpen?: (() => void) | undefined }) {
  if (!props.onOpen) return <span className={props.className}>{props.label}</span>
  const open = props.onOpen
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a button cannot nest in the row's button; Inbox has its own shortcut
    // biome-ignore lint/a11y/useSemanticElements: same reason: the row is itself a button
    <span
      role="button"
      tabIndex={-1}
      className={`${props.className} ${BOT_ASKS_LINK}`}
      title={t("bots.asksOpen")}
      onClick={(e) => {
        e.stopPropagation()
        open()
      }}
    >
      {props.label}
    </span>
  )
}
