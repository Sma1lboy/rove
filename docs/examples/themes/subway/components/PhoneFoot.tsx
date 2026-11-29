import { PowerBars, type Reading } from "./RailFoot.tsx"
import { type Mode, Style, root, words } from "./shared.tsx"

interface Props {
  readonly data: {
    readonly pane: "list" | "session" | "page"
    readonly unreadCount: number
    readonly onNewSession: () => void
    readonly onOpenInbox: () => void
    readonly onOpenSettings: () => void
    readonly usage?: readonly Reading[]
  }
  readonly mode: Mode
  readonly locale: string
}

/** Under the list: the power board and the ways to a new line, the inbox and settings. Nothing under a line. */
export default function PhoneFoot({ data, mode, locale }: Props) {
  const t = words(locale)
  if (data.pane !== "list") return null
  return (
    <div {...root(mode, "sw-phfoot")}>
      <Style />
      <PowerBars usage={data.usage ?? []} resets={t.resets} />
      <div className="sw-phlinks">
        <button type="button" onClick={data.onNewSession}>
          {t.phNew}
        </button>
        <button type="button" onClick={data.onOpenInbox}>
          {t.inbox}
          {data.unreadCount > 0 ? ` ${data.unreadCount}` : ""}
        </button>
        <button type="button" onClick={data.onOpenSettings}>
          ⚙ {t.settings}
        </button>
      </div>
    </div>
  )
}
