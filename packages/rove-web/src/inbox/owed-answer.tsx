import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"
import type { GateRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { askLabel } from "../ui/chat/ask-label.ts"
import { UNSENT_NOTICE } from "../ui/shell/shell.ts"
import { resendGate } from "./inbox-peek.ts"

export function pickedText(gate: GateRow, answer: GateRow["answer"]): string {
  if (answer?.option === undefined) return answer?.text ?? ""
  return askLabel(gate.options.find((o) => o.key === answer.option)?.label ?? answer.option).text
}

export function OwedAnswer({ model, gate }: { model: AppModel; gate: GateRow }) {
  const [busy, setBusy] = useState(false)
  const again = () => {
    setBusy(true)
    void resendGate(model, gate.id).finally(() => setBusy(false))
  }
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={UNSENT_NOTICE} role="alert" data-owed-answer={gate.id}>
        <span className="line-clamp-3 min-w-0 basis-full wrap-anywhere text-foreground">
          {pickedText(gate, gate.answer)}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <Mark is="alert" className="text-warning" />
          {t(gate.unsure ? "chatbar.unsure" : "chatbar.notArrived")}
        </span>
        {gate.unsure && <span className="min-w-0 basis-full text-muted-foreground">{t("chatbar.mayRepeat")}</span>}
        <Button variant="link" hit="tight" disabled={busy} onClick={again}>
          {t("chatbar.resend")}
        </Button>
      </div>
    </Arrive>
  )
}
