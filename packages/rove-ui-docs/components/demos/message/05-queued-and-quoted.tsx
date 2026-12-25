import { Message, MessageQueued, MessageQuote } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const QUEUE = ["Then add a test for three equal lines.", "And open a pull request when the tests pass."]

export default function MessageQueuedAndQuoted() {
  const [queue, setQueue] = useState(QUEUE)
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user">
        <MessageQuote>
          refundShare rounds each line down, so three lines of 33.33 add up to 99.99. I can give the last line whatever
          is left over.
        </MessageQuote>
        Yes, give it to the last line.
      </Message>
      {queue.map((text) => (
        <MessageQueued key={text} onRemove={() => setQueue(queue.filter((item) => item !== text))}>
          {text}
        </MessageQueued>
      ))}
      {queue.length === 0 && (
        <Button size="sm" className="self-start" onClick={() => setQueue(QUEUE)}>
          Queue them again
        </Button>
      )}
    </div>
  )
}
