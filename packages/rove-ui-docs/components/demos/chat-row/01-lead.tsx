import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowLead() {
  return (
    <div className="flex w-full max-w-md flex-col gap-0.5">
      <ChatRow lead="ok">Read src/billing/refund.ts</ChatRow>
      <ChatRow lead="failed">Run bun test billing</ChatRow>
      <ChatRow lead="running">Run bun test billing</ChatRow>
    </div>
  )
}
