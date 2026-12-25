import { CHAT_PANEL, PickerMenu, type PickerRow } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

const ROWS: readonly PickerRow[] = [
  { key: "1", head: "Sessions", name: "Refunds round to the cent", note: "fix/refund-rounding", session: true },
  { key: "2", name: "Search box in the session list", note: "feat/session-search", session: true },
  {
    key: "3",
    head: "Files",
    name: "refund.ts",
    note: "src/billing",
    session: false,
    lead: <Icon name="file" />,
  },
]

export default function ChatComposerPickerMenu() {
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState("")
  return (
    <div className="w-full max-w-md pt-46">
      <div className={CHAT_PANEL}>
        <PickerMenu
          rows={ROWS}
          at={at}
          empty="Nothing matches"
          onHover={setAt}
          onPick={(i) => setPicked(ROWS[i]?.name ?? "")}
        />
        <p className="m-0 px-edge-4 py-3 text-title">{picked ? `@${picked}` : "@"}</p>
      </div>
    </div>
  )
}
