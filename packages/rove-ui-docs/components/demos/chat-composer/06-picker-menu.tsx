import { PickerMenu, type PickerRow } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

const ROWS: readonly PickerRow[] = [
  { key: "1", head: "Sessions", name: "Refunds round to the cent", note: "fix/refund-rounding", session: true },
  { key: "2", name: "Search box in the session list", note: "feat/session-search", session: true },
  { key: "3", head: "Files", name: "refund.ts", note: "src/billing", session: false },
]

export default function ChatComposerPickerMenu() {
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState("")
  return (
    <div className="w-full max-w-md pt-40">
      <div className="relative">
        <PickerMenu
          rows={ROWS}
          at={at}
          empty="No session matches"
          onHover={setAt}
          onPick={(i) => setPicked(ROWS[i]?.name ?? "")}
        />
        <div className="rounded-md border border-border bg-card px-3 py-2.5 text-body">
          {picked ? `@${picked}` : "@"}
        </div>
      </div>
    </div>
  )
}
