import React, { useState } from "react"
import { type Decision, type Words, centreView } from "./shared.tsx"

/** The gold dock: a question the session put to you, with its options; or, without one, the way to the terminal. */
export function Dock({ decision, ask, w }: { decision?: Decision; ask: string; w: Words }) {
  const [text, setText] = useState("")
  if (!decision)
    return (
      <div className="swl-dock">
        <div className="swl-dock-top">
          <span>⚡</span>
          <span>{ask || w.waitDock}</span>
        </div>
        <div className="swl-dock-actions">
          <button type="button" className="swl-dock-btn" onClick={() => centreView.set("terminal")}>
            {w.toTerminal}
          </button>
        </div>
      </div>
    )
  return (
    <div className="swl-dock">
      <div className="swl-dock-top">
        <span>⚡</span>
        <span title={decision.question}>{decision.question}</span>
      </div>
      {decision.options.length > 0 ? (
        <div className="swl-dock-actions">
          {decision.options.map((o) => (
            <button
              type="button"
              key={o.key}
              className={`swl-dock-btn ${o.key === decision.recommended ? "rec" : ""}`}
              title={o.detail ?? (o.key === decision.recommended ? w.recommended : undefined)}
              onClick={() => decision.onAnswer({ option: o.key })}
            >
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="swl-dock-actions"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            decision.onAnswer({ text: text.trim() })
            setText("")
          }}
        >
          <input className="swl-dock-input" value={text} onChange={(e) => setText(e.currentTarget.value)} />
          <button type="submit" className="swl-dock-btn">
            {w.answer}
          </button>
        </form>
      )}
    </div>
  )
}
