import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"
import {
  CHAT_CHIP,
  CHAT_PANEL,
  ChatBar,
  ChatChip,
  ContextRing,
  PickerMenu,
  type PickerRow,
  QueueRows,
  QueueTray,
  SendOrStop,
} from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, useState } from "react"

const LISTS: Record<string, readonly PickerRow[]> = {
  "@": [
    { key: "1", head: "Sessions", name: "Refunds round to the cent", note: "fix/refund-rounding", session: true },
    { key: "2", name: "Search box in the session list", note: "feat/session-search", session: true },
  ],
  "/": [
    { key: "3", head: "Commands", name: "/review", note: "Look over the current diff", session: false },
    { key: "4", name: "/compact", note: "Free up context", session: false },
  ],
}

export default function ChatComposerFull() {
  const [text, setText] = useState("")
  const [running, setRunning] = useState(true)
  const [at, setAt] = useState(0)
  const [queue, setQueue] = useState([{ id: "1", text: "Then run the whole test suite" }])
  const [files, setFiles] = useState([{ id: "log", name: "refund.log", size: 20480 }])
  const [said, setSaid] = useState("")
  const rows = LISTS[text] ?? []
  const drop = (id: string) => setQueue(queue.filter((item) => item.id !== id))
  const pick = (i: number) => {
    const row = rows[i]
    if (row) setText(row.session ? `@${row.name} ` : `${row.name} `)
    setAt(0)
  }
  const send = () => {
    if (!text.trim()) return
    if (running) setQueue([...queue, { id: String(Date.now()), text: text.trim() }])
    else setSaid(text.trim())
    setRunning(true)
    setText("")
    setFiles([])
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (rows.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault()
      setAt((at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length)
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      if (rows.length > 0) pick(at)
      else send()
    }
  }
  return (
    <div className="flex w-full max-w-lg flex-col gap-2 pt-24">
      {said && (
        <p className="m-0 self-end rounded-panel bg-control px-3 py-2 text-body wrap-anywhere" aria-live="polite">
          {said}
        </p>
      )}
      <form
        className={CHAT_PANEL}
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        {rows.length > 0 && <PickerMenu rows={rows} at={at} empty="Nothing matches" onHover={setAt} onPick={pick} />}
        <div className="rounded-t-[inherit] bg-control has-[li]:border-b-hairline has-[li]:border-border has-[li]:py-1.5">
          <QueueTray>
            <QueueRows
              items={queue}
              tag="Next"
              editLabel="Edit"
              removeLabel="Remove"
              onEdit={(item) => {
                setText(item.text)
                drop(item.id)
              }}
              onRemove={(item) => drop(item.id)}
            />
          </QueueTray>
        </div>
        {files.length > 0 && (
          <div className="px-edge-2 pt-edge-2">
            <AttachThumbs items={files} onRemove={(id) => setFiles(files.filter((file) => file.id !== id))} />
          </div>
        )}
        <textarea
          aria-label="Message"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Reply to the agent, or type @ or /"
          className="field-sizing-content max-h-40 resize-none bg-transparent px-edge-4 pt-edge-3 pb-3 text-title leading-[1.4] outline-none placeholder:text-subtle-foreground touch:text-display"
        />
        <ChatBar
          start={
            <>
              <ChatChip
                icon={<Icon name="paperclip" />}
                label="Attach"
                title="Attach a file"
                part="attach"
                onClick={() => setFiles([...files, { id: String(Date.now()), name: "refund.log", size: 20480 }])}
              />
              <button type="button" className={CHAT_CHIP}>
                <span className="min-w-0 truncate">Claude Opus</span>
              </button>
            </>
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
