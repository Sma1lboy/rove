import React from "react"
import Pulse, { type PulseData } from "./Pulse.tsx"
import { Css } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly narrow: boolean
    readonly selectedId?: string
    readonly sessions?: PulseData["sessions"]
    readonly activity?: PulseData["activity"]
    readonly context?: PulseData["context"]
    readonly transcript?: PulseData["transcript"]
  }
}

type Picked = {
  readonly branch?: string
  readonly repo?: string
  readonly engineColor?: string
  readonly diffStats?: PulseData["diffStats"]
  readonly pr?: PulseData["pr"]
}

/** The phone's third pane: every session as the dry garden, with or without one selected. Rove's views are in the bar's menu. */
export default function GardenView({ data, locale }: Props) {
  if (!data.narrow) return null
  const me = data.sessions?.find((s) => s.id === data.selectedId) as Picked | undefined
  return (
    <div className="zen-root zen-panel zen-pgarden">
      <Css />
      <Pulse
        locale={locale}
        data={{
          taskId: data.selectedId ?? "",
          sessions: data.sessions,
          activity: data.activity,
          context: data.selectedId ? data.context : null,
          transcript: data.selectedId ? data.transcript : [],
          branch: me?.branch,
          repo: me?.repo,
          engineColor: me?.engineColor,
          diffStats: me?.diffStats,
          pr: me?.pr,
        }}
      />
    </div>
  )
}
