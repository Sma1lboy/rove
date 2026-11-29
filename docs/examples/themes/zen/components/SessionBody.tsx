import { ui } from "@rove/theme"
import type { ReactNode } from "react"
import React from "react"
import Decisions, { type Decision } from "./Decisions.tsx"
import { Css, useView, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly defaultNode: ReactNode
  readonly data: {
    readonly taskId: string
    readonly narrow: boolean
    readonly decisions?: readonly Decision[]
  }
}

/**
 * The centre: Rove's transcript restyled as plain type (see css-center.ts), the session's open questions, and
 * Rove's composer on a bare hairline; or Rove's terminal, by the header's switch.
 */
export default function SessionBody({ data, defaultNode, locale }: Props) {
  const w = words(locale)
  const view = useView()
  if (view === "terminal")
    return (
      <div className="zen-term">
        <Css />
        {defaultNode}
      </div>
    )
  const mine = (data.decisions ?? []).filter((d) => d.sessionId === data.taskId)
  return (
    <div className={`zen-root zen-body${data.narrow ? " zen-narrow" : ""}`}>
      <Css />
      <div className="zen-stage">
        <ui.Transcript
          taskId={data.taskId}
          show={{ thinking: true, output: true, duration: true, edits: true, open: true }}
        />
      </div>
      <Decisions decisions={mine} w={w} />
      <div className="zen-composer">
        <span className="zen-sigil" aria-hidden="true">
          ›
        </span>
        <ui.Composer taskId={data.taskId} placeholder={w.compose} />
      </div>
    </div>
  )
}
