import { useEffect, useRef } from "react"
import { Message, MessageAction, MessageAvatar, MessagePending } from "../ai/message"
import { Icon } from "../icon"
import { type Step, usePlayback } from "./playback"
import { TurnSteps } from "./turn"

const plain = (steps: readonly Step[]): string =>
  steps
    .filter((step) => step.kind === "text")
    .map((step) => step.text)
    .join("\n\n")

export function AgentTurn({
  ask,
  steps,
  start = "begin",
  playing,
  agent = "Rove",
  time,
  avatars = true,
  onDone,
  onRetry,
}: {
  ask: string
  steps: readonly Step[]
  start?: "begin" | "end"
  playing: boolean
  agent?: string
  time?: string
  avatars?: boolean
  onDone?: () => void
  onRetry?: () => void
}) {
  const { live, done, answer } = usePlayback(steps, playing, start)
  const was = useRef(done)
  const finish = useRef(onDone)
  finish.current = onDone
  useEffect(() => {
    if (done && !was.current) finish.current?.()
    was.current = done
  }, [done])
  const settled = done || !playing
  return (
    <>
      <Message from="user" time={time} copyText={ask}>
        {ask}
      </Message>
      <Message
        from="assistant"
        name={avatars ? agent : undefined}
        avatar={
          avatars ? (
            <MessageAvatar name={agent} className="@max-[34rem]/chat:hidden">
              <Icon name="planet" />
            </MessageAvatar>
          ) : undefined
        }
        copyText={settled ? plain(steps) : undefined}
        actions={settled && onRetry ? <MessageAction icon="refresh" label="Try again" onClick={onRetry} /> : undefined}
      >
        {live.length ? <TurnSteps steps={live} onAnswer={answer} /> : <MessagePending />}
      </Message>
    </>
  )
}
