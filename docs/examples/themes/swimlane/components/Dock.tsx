import { ui } from "@rove/theme"
import React from "react"
import { type Decision, type Words, centreView } from "./shared.tsx"

/** The gold dock: the question a session put to you, answered through Rove's own control; or, without one, the way to the terminal. */
export function Dock({ decision, ask, w }: { decision?: Decision; ask: string; w: Words }) {
  return (
    <div className="swl-dock">
      <div className="swl-dock-top">
        <span>⚡</span>
        <span title={decision?.question}>{decision?.question ?? (ask || w.waitDock)}</span>
      </div>
      {decision ? (
        <ui.Decision decision={decision} sendLabel={w.answer} />
      ) : (
        <div className="swl-dock-actions">
          <button type="button" className="swl-dock-btn" onClick={() => centreView.set("terminal")}>
            {w.toTerminal}
          </button>
        </div>
      )}
    </div>
  )
}
