import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowLead() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel px-edge-4 py-edge-2">
      <ChatRow lead="ok">Read src/billing/refund.ts</ChatRow>
      <ChatRow lead="failed">Run bun test billing</ChatRow>
      <ChatRow lead="running">Run bun test billing</ChatRow>
    </div>
  )
}
