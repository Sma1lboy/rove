import { Conversation } from "@sma1lboy/rove-ui/ai/conversation.tsx"
import { Markdown } from "@sma1lboy/rove-ui/ai/markdown.tsx"
import { Message } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const ASK = ["Why does a partial refund lose a cent?", "Fix it.", "Add a test for three equal lines.", "Run the tests."]
const SAY = [
  "`refundShare` rounds each line down, so three lines of 33.33 add up to 99.99.",
  "Done. The last line now takes whatever is left.",
  "Added `keeps every cent on three equal lines` to `test/refund.test.ts`.",
  "**14 of 14** pass.",
]

export default function ConversationDemo() {
  const [turns, setTurns] = useState(3)
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <div className="flex h-80 flex-col rounded-panel bg-panel outline-hairline outline-border/60">
        <Conversation>
          {Array.from({ length: turns }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: turns only grow at the end
            <div key={i} className="flex flex-col gap-6">
              <Message from="user">{ASK[i % ASK.length]}</Message>
              <Message from="assistant">
                <Markdown>{SAY[i % SAY.length] ?? ""}</Markdown>
              </Message>
            </div>
          ))}
        </Conversation>
      </div>
      <Button className="self-start" onClick={() => setTurns(turns + 1)}>
        Add a turn
      </Button>
    </div>
  )
}
