import { Conversation, ConversationDivider } from "@sma1lboy/rove-ui/ai/conversation.tsx"
import { Message } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function ConversationDividers() {
  const [restored, setRestored] = useState(false)
  return (
    <div className="flex h-96 w-full max-w-xl flex-col rounded-panel bg-panel outline-hairline outline-border/60">
      <Conversation>
        <ConversationDivider>Yesterday</ConversationDivider>
        <Message from="user">Why does a partial refund lose a cent?</Message>
        <Message from="assistant">Each line is rounded down before the sum.</Message>
        <ConversationDivider>Earlier messages were summed up to free space</ConversationDivider>
        <Message from="user">Fix it.</Message>
        <Message from="assistant">Done. The last line now takes whatever is left.</Message>
        <ConversationDivider
          action={
            <Button size="sm" disabled={restored} onClick={() => setRestored(true)}>
              {restored ? "Restored" : "Restore"}
            </Button>
          }
        >
          Checkpoint · 3 files changed
        </ConversationDivider>
        <Message from="user">Now rename the function.</Message>
      </Conversation>
    </div>
  )
}
