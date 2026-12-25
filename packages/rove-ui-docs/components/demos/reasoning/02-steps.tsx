import { Reasoning, ReasoningChip, ReasoningStep } from "@sma1lboy/rove-ui/ai/reasoning.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { IconFile, IconWorld } from "@tabler/icons-react"
import { useEffect, useState } from "react"

const LAST = 4

export default function ReasoningSteps() {
  const [at, setAt] = useState(LAST)
  useEffect(() => {
    const done = at >= LAST
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(() => setAt(done ? 0 : at + 1), done ? 4000 : 1400)
    return () => window.clearTimeout(id)
  }, [at])
  const state = (step: number) => (at > step ? "done" : at === step ? "active" : "todo")
  return (
    <div className="flex min-h-80 w-full max-w-xl flex-col gap-4">
      <Button size="sm" className="self-start" onClick={() => setAt(0)}>
        Replay
      </Button>
      <Reasoning streaming={at < LAST} seconds={at < LAST ? undefined : 6} defaultOpen>
        <ReasoningStep label="Find where a refund is split" duration={at > 0 ? "0.4s" : undefined} state={state(0)}>
          <ReasoningChip>
            <IconFile />
            src/billing/refund.ts
          </ReasoningChip>
          <ReasoningChip>
            <IconFile />
            src/billing/lines.ts
          </ReasoningChip>
        </ReasoningStep>
        {at >= 1 && (
          <ReasoningStep label="Check how other shops round" state={state(1)}>
            <ReasoningChip>
              <IconWorld />
              docs.stripe.com
            </ReasoningChip>
            <ReasoningChip>
              <IconWorld />
              developer.mozilla.org
            </ReasoningChip>
          </ReasoningStep>
        )}
        {at >= 2 && (
          <ReasoningStep
            label="Rounding each line down loses up to one cent per line"
            note="Three lines of 33.33 add up to 99.99."
            state={state(2)}
          />
        )}
        {at >= 3 && <ReasoningStep label="Give what is left to the last line" state={state(3)} />}
      </Reasoning>
    </div>
  )
}
