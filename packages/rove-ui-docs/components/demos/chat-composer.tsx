import { ChatBar, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

export default function ChatComposerDemo() {
  const [text, setText] = useState("")
  return (
    <form
      className="flex w-full max-w-md flex-col rounded-md border border-border bg-card"
      onSubmit={(e) => {
        e.preventDefault()
        setText("")
      }}
    >
      <input
        aria-label="Message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Reply to the agent"
        className="bg-transparent px-3 py-2.5 text-body outline-none placeholder:text-subtle-foreground"
      />
      <ChatBar
        start={null}
        end={
          <SendOrStop
            stops={false}
            ready={text.trim().length > 0}
            busy={false}
            sendLabel="Send"
            stopLabel="Stop"
            onStop={() => {}}
          />
        }
      />
    </form>
  )
}
