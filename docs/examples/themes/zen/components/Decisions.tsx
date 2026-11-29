import { ui } from "@rove/theme"
import React from "react"
import type { Words } from "./shared.tsx"

export interface Decision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly at: number
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

/** The session's open questions to you: the question as a waiting line, Rove's answers under it as underlined words. */
export default function Decisions({ decisions, w }: { decisions: readonly Decision[]; w: Words }) {
  if (!decisions.length) return null
  return (
    <div className="zen-decisions">
      {decisions.map((d) => (
        <div key={d.id} className="zen-decision">
          <div className="zen-checklist">
            <div>
              <span className="zen-wait">○</span>
              {w.decide} · {d.question}
            </div>
          </div>
          <ui.Decision decision={d} />
        </div>
      ))}
    </div>
  )
}
