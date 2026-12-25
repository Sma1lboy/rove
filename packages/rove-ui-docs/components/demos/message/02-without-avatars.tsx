import { Markdown } from "@sma1lboy/rove-ui/ai/markdown.tsx"
import { Message } from "@sma1lboy/rove-ui/ai/message.tsx"

const ANSWER = "Done. The last line now takes the remainder, and `bun test billing` passes **14 of 14**."

export default function MessageWithoutAvatars() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user" time="9:44">
        Go ahead and fix it.
      </Message>
      <Message from="assistant" copyText={ANSWER}>
        <Markdown>{ANSWER}</Markdown>
      </Message>
    </div>
  )
}
