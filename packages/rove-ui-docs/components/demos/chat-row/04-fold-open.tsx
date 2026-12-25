import { ChatFoldRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowFoldOpen() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel px-edge-4 py-edge-2">
      <ChatFoldRow open fit summary="Edit src/billing/refund.ts">
        <div className="my-1 flex flex-col rounded-item bg-control px-3 py-2 font-mono text-meta leading-[1.6]">
          <span className="text-destructive">- return Math.floor(amount * 100) / 100</span>
          <span className="text-success">+ return Math.round(amount * 100) / 100</span>
        </div>
      </ChatFoldRow>
    </div>
  )
}
