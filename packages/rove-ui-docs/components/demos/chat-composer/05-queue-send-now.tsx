import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerQueueSendNow() {
  const items = [
    { id: "1", text: "Rebase on main first" },
    { id: "2", text: "Then run the whole test suite" },
  ]
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card pb-1">
      <QueueRows items={items} tag="queued" fixed={(item) => item.id === "1"} nowLabel="Send now" onNow={() => {}} />
    </div>
  )
}
