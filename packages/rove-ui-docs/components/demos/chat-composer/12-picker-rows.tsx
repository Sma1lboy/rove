import { CHAT_PANEL, PickerMenu, type PickerRow } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

const ROWS: readonly PickerRow[] = [
  { key: "1", head: "Commands", name: "/review", note: "Look over the current diff", session: false },
  {
    key: "2",
    name: "/compact",
    note: "Free up context",
    session: false,
    trail: <span className="flex-none text-meta text-subtle-foreground">72% full</span>,
  },
  {
    key: "3",
    name: "/release",
    note: "Cut a release from main",
    session: false,
    dim: true,
    trail: <span className="flex-none text-meta text-subtle-foreground">not on main</span>,
  },
]

export default function ChatComposerPickerRows() {
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState("/")
  return (
    <div className="w-full max-w-md pt-36">
      <div className={CHAT_PANEL}>
        <PickerMenu
          rows={ROWS}
          at={at}
          empty="Nothing matches"
          onHover={setAt}
          onPick={(i) => setPicked(ROWS[i]?.name ?? "/")}
        />
        <p className="m-0 px-4 py-3.5 text-title">{picked}</p>
      </div>
    </div>
  )
}
