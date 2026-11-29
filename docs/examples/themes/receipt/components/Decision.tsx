import { ui } from "@rove/theme"
import React from "react"
import { words } from "./words.ts"

export interface Decision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

/** A question the session is waiting on, printed on its receipt; Rove's own control draws the answers. */
export function DecisionSlip({ decision, locale }: { decision: Decision; locale: string }) {
  const w = words(locale)
  return (
    <div className="rc-decision">
      <div className="rc-decision-h">{w("decision")}</div>
      <p className="rc-decision-q">{decision.question}</p>
      <ui.Decision decision={decision} sendLabel={w("stamp")} />
    </div>
  )
}
