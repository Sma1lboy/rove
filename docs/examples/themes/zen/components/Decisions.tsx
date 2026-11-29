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

/** The session's open questions to you: the question as a waiting line, its options as underlined links that answer it. */
export default function Decisions({ decisions, w }: { decisions: readonly Decision[]; w: Words }) {
  if (!decisions.length) return null
  return (
    <>
      {decisions.map((d) => (
        <div key={d.id} className="zen-entry zen-decision">
          <div className="zen-checklist">
            <div>
              <span className="zen-wait">○</span>
              {w.decide} · {d.question}
            </div>
          </div>
          {d.options.length > 0 ? (
            <div className="zen-actions">
              {d.options.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className="zen-act"
                  data-recommended={o.key === d.recommended}
                  title={o.detail}
                  onClick={() => d.onAnswer({ option: o.key })}
                >
                  → {o.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="zen-quiet">{w.decideText}</div>
          )}
        </div>
      ))}
    </>
  )
}
