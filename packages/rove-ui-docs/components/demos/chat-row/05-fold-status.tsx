import { ChatFoldRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowFoldStatus() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel px-edge-4 py-edge-2">
      <ChatFoldRow lead="running" doing="executing" summary="Run bun test billing">
        <p className="my-1 rounded-item bg-control px-3 py-2 font-mono text-meta text-subtle-foreground">
          12 passed, 0 failed so far
        </p>
      </ChatFoldRow>
      <ChatFoldRow open lead="failed" summary="Run bun test billing">
        <p className="my-1 rounded-item bg-destructive/10 px-3 py-2 font-mono text-meta text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]">
          refund.test.ts: expected 1.01, got 1
        </p>
      </ChatFoldRow>
    </div>
  )
}
