import { CHAT_PANEL, ChatBar, ChatChip, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

export default function ChatComposerDemo() {
  const [text, setText] = useState("")
  return (
    <form
      className={`${CHAT_PANEL} w-full max-w-md`}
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
        className="bg-transparent px-edge-4 pt-edge-3 pb-3 text-title outline-none placeholder:text-subtle-foreground touch:text-display"
      />
      <ChatBar
        start={
          <ChatChip
            icon={<Icon name="paperclip" />}
            label="Attach"
            title="Attach a file"
            part="attach"
            onClick={() => {}}
          />
        }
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
