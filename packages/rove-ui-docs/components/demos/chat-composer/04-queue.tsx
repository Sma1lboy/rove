import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useState } from "react"

export default function ChatComposerQueue() {
  const [queue, setQueue] = useState([
    { id: "1", text: "Then run the whole test suite" },
    { id: "2", text: "Open a pull request when it passes" },
  ])
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card pb-1">
      <QueueRows
        items={queue}
        tag="next"
        editLabel="Edit"
        removeLabel="Remove"
        onEdit={(item) => setQueue(queue.filter((q) => q.id !== item.id))}
        onRemove={(item) => setQueue(queue.filter((q) => q.id !== item.id))}
      />
    </div>
  )
}
