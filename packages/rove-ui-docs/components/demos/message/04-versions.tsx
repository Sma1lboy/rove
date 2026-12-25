import { Message, MessageAction, MessageAvatar, MessageBranch } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

const ANSWERS = [
  "Give the leftover cent to the last line.",
  "Give the leftover cent to the line with the largest amount, where it is least visible.",
  "Round every line to nearest and take the difference off the first line.",
]

export default function MessageVersions() {
  const [answers, setAnswers] = useState(2)
  const [at, setAt] = useState(1)
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user">Where should the leftover cent go?</Message>
      <Message
        from="assistant"
        name="Rove"
        avatar={
          <MessageAvatar name="Rove">
            <Icon name="planet" />
          </MessageAvatar>
        }
        actionsShown="always"
        copyText={ANSWERS[at]}
        actions={
          <>
            <MessageAction
              icon="refresh"
              label="Try again"
              disabled={answers >= ANSWERS.length}
              onClick={() => {
                setAt(answers)
                setAnswers(answers + 1)
              }}
            />
            <MessageBranch index={at} count={answers} onChange={setAt} />
          </>
        }
      >
        <span key={at} className="block motion-safe:animate-fade-in">
          {ANSWERS[at]}
        </span>
      </Message>
    </div>
  )
}
