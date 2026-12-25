import { CHAT_PANEL, QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

const ITEMS = [
  { id: "1", text: "Rebase on main first", pending: true, files: 0 },
  { id: "2", text: "Then compare against this log", files: 1 },
  {
    id: "3",
    text: "Open a pull request when the whole suite passes, and say in the description which tests you added",
    files: 0,
  },
]

export default function ChatComposerQueuePending() {
  return (
    <div className={`${CHAT_PANEL} w-full max-w-md pb-1.5`}>
      <QueueRows
        items={ITEMS}
        tag={(item) => (item.pending ? "Sending" : "Next")}
        before={(item) => (item.files > 0 ? <Icon name="paperclip" className="flex-none" /> : null)}
      />
    </div>
  )
}
