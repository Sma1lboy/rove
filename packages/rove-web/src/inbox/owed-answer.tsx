import { gateDeliveryText, gateWaitRetries } from "@sma1lboy/rove-client/lib/inbox.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Spinner } from "@sma1lboy/rove-ui/display/spinner.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Arrive, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"
import type { GateRow } from "rove-bridge/protocol"
import { t, tTui } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { askLabel } from "../ui/chat/ask-label.ts"
import { UNSENT_NOTICE } from "../ui/shell/shell.ts"
import { SHOW_PICK_MS, resendGate } from "./inbox-peek.ts"

export function pickedText(gate: GateRow, answer: GateRow["answer"]): string {
  if (answer?.option === undefined) return answer?.text ?? ""
  return askLabel(gate.options.find((o) => o.key === answer.option)?.label ?? answer.option).text
}

const owedLine = (gate: GateRow) => gateDeliveryText(gate, (key, params) => tTui("workspace", key, params))

export function OwedAnswer({ model, gate }: { model: AppModel; gate: GateRow }) {
  const [busy, setBusy] = useState(false)
  const again = () => {
    setBusy(true)
    const shown = new Promise<void>((resolve) => window.setTimeout(resolve, SHOW_PICK_MS))
    void Promise.all([resendGate(model, gate.id), shown]).finally(() => setBusy(false))
  }
  const sending = busy || gate.sending === true
  const waits = gateWaitRetries(gate.wait)
  const line = owedLine({ ...gate, sending })
  return (
    <Arrive fresh plain leave={() => true}>
      <div
        className={`${UNSENT_NOTICE} narrow:group-data-bot/chat:px-[19px]`}
        role="alert"
        data-owed-answer={gate.id}
        data-owed-state={sending ? "sending" : (gate.wait?.reason ?? "owed")}
      >
        <span className="line-clamp-3 min-w-0 basis-full wrap-anywhere text-foreground">
          {pickedText(gate, gate.answer)}
        </span>
        <Swap on={line} className="flex min-w-0 items-center gap-1.5">
          {sending ? (
            <Spinner size="xs" label={t("chatbar.sending")} />
          ) : (
            <Mark is={waits ? "clock" : "alert"} className={waits ? "text-muted-foreground" : "text-warning"} />
          )}
          <span className="min-w-0 wrap-anywhere">{line}</span>
        </Swap>
        {!sending && !waits && (
          <Button variant="link" hit="tight" onClick={again}>
            {t("chatbar.resend")}
          </Button>
        )}
      </div>
    </Arrive>
  )
}
