import { CHAT_ENGINE_COMPACT, CHAT_ENGINE_FULL, CHAT_ENGINE_TEXT } from "@sma1lboy/rove-ui/chat-composer.tsx"
import type { ReactNode } from "react"
import { ChipPopover } from "../../new-session/new-session-menus.tsx"
import { EngineIcon, type EngineIconData } from "../../ui/brand/engine-icon.tsx"

export function EngineChipLabel({
  text,
  compact,
  icon,
}: { text: string; compact?: string; icon: EngineIconData | undefined }) {
  if (icon)
    return (
      <>
        <EngineIcon icon={icon} />
        <span className="sr-only">{text}</span>
      </>
    )
  const short = compact && compact !== text ? compact : null
  return (
    <>
      <span className={short ? CHAT_ENGINE_FULL : CHAT_ENGINE_TEXT}>{text}</span>
      {short && <span className={CHAT_ENGINE_COMPACT}>{short}</span>}
    </>
  )
}

export function ChatChip(props: {
  title: string
  label: ReactNode
  onOpen: () => void
  onClose?: () => void
  children: (close: () => void) => ReactNode
}) {
  return <ChipPopover field="chat-engine" align="end" chat sans tall {...props} />
}
