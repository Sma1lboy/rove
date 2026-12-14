import { ChatFoldRow, ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-0.5">
      <ChatRow lead="ok">Read src/billing/refund.ts</ChatRow>
      <ChatFoldRow summary="Edit src/billing/refund.ts">
        <pre className="m-0 py-1 font-mono text-meta text-muted-foreground">
          {"- return Math.floor(amount * 100) / 100\n+ return Math.round(amount * 100) / 100"}
        </pre>
      </ChatFoldRow>
      <ChatRow lead="failed">Run bun test billing</ChatRow>
      <ChatRow lead="running" doing="executing">
        Run bun test billing
      </ChatRow>
    </div>
  )
}
