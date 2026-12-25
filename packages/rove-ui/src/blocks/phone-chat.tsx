import { useState } from "react"
import { Conversation } from "../ai/conversation"
import { PromptSuggestions } from "../ai/prompt-suggestions"
import { cn } from "../cn"
import { Icon } from "../icon"
import { GlassButton, PhoneBar } from "../phone"
import { StatusDots } from "../status-dots"
import { AgentTurn } from "./agent-turn"
import { Composer } from "./composer"
import { DEMO_PROMPTS, FIX_TURN, SHORT_TURN } from "./demo-data"
import type { Step } from "./playback"

interface Turn {
  readonly id: number
  readonly ask: string
  readonly steps: readonly Step[]
  readonly start: "begin" | "end"
}

export function PhoneChat({
  title = "Partial refunds lose a cent",
  ask = "A partial refund on three equal lines pays back 99.99. Fix it.",
  className,
}: {
  title?: string
  ask?: string
  className?: string
}) {
  const [turns, setTurns] = useState<readonly Turn[]>([{ id: 0, ask, steps: FIX_TURN, start: "end" }])
  const [state, setState] = useState<"working" | "paused" | "done">("done")
  const [draft, setDraft] = useState("")
  const send = (text: string) => {
    setTurns([
      ...turns.map((turn): Turn => ({ ...turn, start: "end" })),
      { id: turns.length, ask: text, steps: turns.length % 2 ? SHORT_TURN : FIX_TURN, start: "begin" },
    ])
    setState("working")
  }
  return (
    <div
      className={cn(
        "relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-[max(2.5rem,calc(var(--radius-panel)*2))] bg-panel text-left font-sans text-body text-foreground outline-hairline outline-border/60 [--conversation-width:100%]",
        className,
      )}
    >
      <div className="px-2 pt-3">
        <PhoneBar
          back={{ label: "Back to sessions", onClick: () => {} }}
          center={
            <span className="my-2 flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-control px-4 text-body font-medium">
              <StatusDots look={state} />
              <span className="min-w-0 truncate" data-tip={title} data-tip-cut="">
                {title}
              </span>
            </span>
          }
        >
          <GlassButton label="More" onClick={() => {}}>
            <Icon name="more" size="md" />
          </GlassButton>
        </PhoneBar>
      </div>
      <Conversation contentClassName="gap-5! px-3! pt-3! pb-4!">
        {turns.map((turn, i) => (
          <AgentTurn
            key={turn.id}
            ask={turn.ask}
            steps={turn.steps}
            start={turn.start}
            avatars={false}
            playing={i < turns.length - 1 || state !== "paused"}
            onDone={() => setState("done")}
          />
        ))}
      </Conversation>
      <div className="flex flex-col gap-2 px-2 pb-2">
        {state === "done" && (
          <PromptSuggestions items={DEMO_PROMPTS.slice(2)} scroll onPick={(item) => send(item.text)} />
        )}
        <Composer
          value={draft}
          onChange={setDraft}
          onSend={send}
          onStop={() => setState("paused")}
          busy={state === "working"}
          percent={42}
          placeholder="Reply"
          className="rounded-[max(2rem,calc(var(--radius-panel)*2-8px))]!"
        />
      </div>
    </div>
  )
}
