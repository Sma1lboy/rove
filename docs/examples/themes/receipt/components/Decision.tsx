import React, { useState } from "react"
import { words } from "./words.ts"

export interface Decision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

/** A question the session is waiting on, printed on its receipt with one stamp per answer. */
export function DecisionSlip({ decision, locale }: { decision: Decision; locale: string }) {
  const w = words(locale)
  const [text, setText] = useState("")
  const [sent, setSent] = useState(false)
  const answer = (a: { option: string } | { text: string }) => {
    setSent(true)
    decision.onAnswer(a)
  }
  return (
    <div className="rc-decision">
      <div className="rc-decision-h">{w("decision")}</div>
      <p className="rc-decision-q">{decision.question}</p>
      {decision.options.length > 0 ? (
        <div className="rc-decision-opts">
          {decision.options.map((o) => (
            <button
              type="button"
              key={o.key}
              className={`rc-stampbtn ${o.key === decision.recommended ? "is-rec" : ""}`}
              title={o.detail}
              disabled={sent}
              onClick={() => answer({ option: o.key })}
            >
              {o.label}
              {o.key === decision.recommended && <small>{w("recommended")}</small>}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="rc-decision-text"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) answer({ text: text.trim() })
          }}
        >
          <input
            value={text}
            placeholder={w("answer")}
            aria-label={w("answer")}
            disabled={sent}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          <button type="submit" className="rc-stampbtn is-rec" disabled={sent || !text.trim()}>
            {w("stamp")}
          </button>
        </form>
      )}
    </div>
  )
}
