import type { GateRow } from "rove-bridge/protocol"
import { answerGate } from "./inbox-peek.ts"
import type { AppModel } from "./model.ts"
import { BOT_ASK, BOT_ASK_CHOICES, BOT_ASK_CONTEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Mark } from "./ui/glyph.tsx"
import { PEEK_QUESTION } from "./ui/inbox-peek.ts"

export function GateAsks({ model, gates }: { model: AppModel; gates: readonly GateRow[] }) {
  return gates.map((gate) => (
    <div key={gate.id} className={BOT_ASK} data-tp-part="gate-ask">
      <p className={PEEK_QUESTION}>{gate.question}</p>
      {gate.context && <p className={BOT_ASK_CONTEXT}>{gate.context}</p>}
      <div className={BOT_ASK_CHOICES}>
        {gate.options.map((option) => (
          <Button
            key={option.key}
            title={option.detail}
            variant="toolbar"
            className="whitespace-nowrap"
            onClick={() => void answerGate(model, gate.id, { option: option.key })}
          >
            {option.key === gate.recommended && <Mark is="star" className="mr-1" />}
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  ))
}
