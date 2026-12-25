import { JumpToLatest } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { useRef, useState } from "react"

const STEPS = [
  "Read src/billing/refund.ts",
  "Search Math.floor in src",
  "Edit src/billing/refund.ts",
  "Run bun test billing",
  "Read refund.test.ts",
  "Edit refund.test.ts",
  "Run bun test billing",
  "Read CHANGELOG.md",
  "Commit the change",
]

export default function ChatComposerJumpToLatest() {
  const list = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(true)
  return (
    <div className="relative w-full max-w-md overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
      <div
        ref={list}
        className="h-40 overflow-y-auto px-4 py-3"
        onScroll={({ currentTarget: el }) => setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 24)}
      >
        {STEPS.map((step, i) => (
          <ChatRow key={`${i + 1}`} lead="ok">
            {step}
          </ChatRow>
        ))}
      </div>
      {away && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1 flex [&>*]:pointer-events-auto">
          <JumpToLatest
            label="Latest"
            onClick={() => list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" })}
          />
        </div>
      )}
    </div>
  )
}
