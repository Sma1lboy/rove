import { CHAT_PANEL, QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

export default function ChatComposerQueueSendNow() {
  const [items, setItems] = useState([
    { id: "1", text: "Rebase on main first" },
    { id: "2", text: "Then run the whole test suite" },
    { id: "3", text: "Open a pull request when it passes" },
  ])
  return (
    <div className={`${CHAT_PANEL} w-full max-w-md py-edge-2`}>
      <QueueRows
        items={items}
        tag={(item) => (item.id === "1" ? "Sending" : "Queued")}
        fixed={(item) => item.id === "1"}
        nowLabel="Send now"
        onNow={(item) => setItems(items.filter((other) => other.id !== item.id))}
        removeLabel="Remove"
        onRemove={(item) => setItems(items.filter((other) => other.id !== item.id))}
      />
    </div>
  )
}
