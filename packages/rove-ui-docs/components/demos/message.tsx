import { type Feedback, Message, MessageAction, MessageAvatar, MessageFeedback } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

export default function MessageDemo() {
  const [liked, setLiked] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>("up")
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user" time="9:41" copyText="Why does a partial refund lose a cent?">
        Why does a partial refund lose a cent?
      </Message>
      <Message
        from="assistant"
        name="Rove"
        time="9:41"
        avatar={
          <MessageAvatar name="Rove">
            <Icon name="planet" />
          </MessageAvatar>
        }
        actionsShown="always"
        copyText="refundShare rounds each line down, so three lines of 33.33 add up to 99.99."
        actions={
          <>
            <MessageAction icon="refresh" label="Try again" onClick={() => {}} />
            <MessageFeedback value={feedback} onChange={setFeedback} />
            <MessageAction
              icon="bookmark"
              label={liked ? "Saved" : "Save this answer"}
              on={liked}
              onClick={() => setLiked(!liked)}
            />
          </>
        }
      >
        refundShare rounds each line down, so three lines of 33.33 add up to 99.99. I can give the last line whatever is
        left over.
      </Message>
    </div>
  )
}
