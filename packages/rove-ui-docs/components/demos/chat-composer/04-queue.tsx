import { CHAT_PANEL, ChatBar, QueueRows, QueueTray, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

export default function ChatComposerQueue() {
  const [queue, setQueue] = useState([
    { id: "1", text: "Then run the whole test suite" },
    { id: "2", text: "Open a pull request when it passes" },
  ])
  const [text, setText] = useState("")
  const drop = (id: string) => setQueue(queue.filter((item) => item.id !== id))
  return (
    <form
      className={`${CHAT_PANEL} w-full max-w-md`}
      onSubmit={(e) => {
        e.preventDefault()
        setQueue([...queue, { id: String(Date.now()), text: text.trim() }])
        setText("")
      }}
    >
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
      <input
        aria-label="Message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Add another message to the queue"
        className="bg-transparent px-edge-4 pt-edge-3 pb-3 text-title outline-none placeholder:text-subtle-foreground touch:text-display"
      />
      <ChatBar
        start={null}
        end={
          <SendOrStop
            stops={false}
            ready={text.trim().length > 0}
            busy={false}
            sendLabel="Queue"
            stopLabel="Stop"
            onStop={() => {}}
          />
        }
      />
    </form>
  )
}
