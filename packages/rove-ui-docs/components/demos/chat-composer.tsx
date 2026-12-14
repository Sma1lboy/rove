import {
  ChatBar,
  ChatChip,
  ContextRing,
  JumpToLatest,
  PickerMenu,
  type PickerRow,
  QueueRows,
  SendOrStop,
} from "@sma1lboy/rove-ui/chat-composer.tsx"
import { IconPaperclip } from "@tabler/icons-react"
import { useState } from "react"

const SESSIONS: readonly PickerRow[] = [
  { key: "1", head: "Sessions", name: "Refunds round to the cent", note: "fix/refund-rounding", session: true },
  { key: "2", name: "Search box in the session list", note: "feat/session-search", session: true },
]

export default function ChatComposerDemo() {
  const [text, setText] = useState("")
  const [running, setRunning] = useState(true)
  const [at, setAt] = useState(0)
  const [queue, setQueue] = useState([{ id: "1", text: "Then run the whole test suite" }])
  const drop = (id: string) => setQueue(queue.filter((q) => q.id !== id))
  const send = () => {
    if (!text.trim()) return
    if (running) setQueue([...queue, { id: String(Date.now()), text: text.trim() }])
    setRunning(true)
    setText("")
  }
  return (
    <div className="flex w-full max-w-md flex-col pt-20">
      <JumpToLatest label="Latest" onClick={() => {}} />
      <form
        className="relative flex flex-col rounded-md border border-border bg-card"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        {text.startsWith("@") && (
          <PickerMenu
            rows={SESSIONS}
            at={at}
            empty="No session matches"
            onHover={setAt}
            onPick={(i) => setText(`@${SESSIONS[i]?.name} `)}
          />
        )}
        <QueueRows
          items={queue}
          tag="next"
          editLabel="Edit"
          removeLabel="Remove"
          onEdit={(item) => {
            setText(item.text)
            drop(item.id)
          }}
          onRemove={(item) => drop(item.id)}
        />
        <input
          aria-label="Message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Reply to the agent, or type @"
          className="bg-transparent px-3 py-2.5 text-body outline-none placeholder:text-subtle-foreground"
        />
        <ChatBar
          start={
            <ChatChip
              icon={<IconPaperclip aria-hidden="true" />}
              label="Attach"
              title="Attach a file"
              part="attach"
              onClick={() => {}}
            />
          }
          end={
            <>
              <ContextRing percent={72} label="Context is 72% full" onClick={() => {}} />
              <SendOrStop
                stops={running && !text.trim()}
                ready={text.trim().length > 0}
                busy={false}
                sendLabel="Send"
                stopLabel="Stop"
                onStop={() => setRunning(false)}
              />
            </>
          }
        />
      </form>
    </div>
  )
}
