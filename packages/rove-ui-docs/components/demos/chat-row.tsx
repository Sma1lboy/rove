import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowDemo() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel px-edge-4 py-edge-2">
      <ChatRow lead="ok">Read src/billing/refund.ts</ChatRow>
      <ChatRow lead="ok">Edit src/billing/refund.ts</ChatRow>
      <ChatRow lead="running" doing="executing">
        Run bun test billing
      </ChatRow>
    </div>
  )
}
