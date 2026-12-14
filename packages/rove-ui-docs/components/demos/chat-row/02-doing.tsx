import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"

export default function ChatRowDoing() {
  return (
    <div className="flex w-full max-w-md flex-col gap-0.5">
      <ChatRow lead="running" doing="thinking">
        Thinking about the rounding bug
      </ChatRow>
      <ChatRow lead="running" doing="searching">
        Search refund in src
      </ChatRow>
      <ChatRow lead="running" doing="reading">
        Read src/billing/refund.ts
      </ChatRow>
      <ChatRow lead="running" doing="executing">
        Run bun test billing
      </ChatRow>
    </div>
  )
}
