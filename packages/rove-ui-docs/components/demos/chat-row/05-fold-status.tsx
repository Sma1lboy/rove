import { ChatFoldRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowFoldStatus() {
  return (
    <div className="flex w-full max-w-md flex-col gap-0.5">
      <ChatFoldRow lead="running" doing="executing" summary="Run bun test billing">
        <p className="m-0 py-1 font-mono text-meta text-muted-foreground">12 passed, 0 failed so far</p>
      </ChatFoldRow>
      <ChatFoldRow lead="failed" summary="Run bun test billing">
        <p className="m-0 py-1 font-mono text-meta text-destructive">refund.test.ts: expected 1.01, got 1</p>
      </ChatFoldRow>
    </div>
  )
}
