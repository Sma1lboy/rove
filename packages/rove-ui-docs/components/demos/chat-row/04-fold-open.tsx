import { ChatFoldRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowFoldOpen() {
  return (
    <div className="w-full max-w-md">
      <ChatFoldRow open fit summary="Edit src/billing/refund.ts">
        <pre className="m-0 py-1 font-mono text-meta text-muted-foreground">
          {"- return Math.floor(amount * 100) / 100\n+ return Math.round(amount * 100) / 100"}
        </pre>
      </ChatFoldRow>
    </div>
  )
}
