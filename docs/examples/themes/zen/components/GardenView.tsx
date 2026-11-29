import React from "react"
import Pulse, { type PulseData } from "./Pulse.tsx"
import { Css } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly narrow: boolean
    readonly selectedId?: string
    readonly onShowView: (kind: string) => void
    readonly sessions?: PulseData["sessions"]
    readonly activity?: PulseData["activity"]
    readonly context?: PulseData["context"]
    readonly transcript?: PulseData["transcript"]
  }
}

/** Rove's views of the selected session, under the mockup's kanji: they leave the garden. */
const KANJI: readonly (readonly [string, string, string])[] = [
  ["diff", "改", "diff"],
  ["files", "文", "files"],
  ["quota", "境", "context"],
]

type Picked = {
  readonly branch?: string
  readonly repo?: string
  readonly engineColor?: string
  readonly diffStats?: PulseData["diffStats"]
  readonly pr?: PulseData["pr"]
}

/** The phone's third pane: every session as the dry garden, with or without one selected. The desktop has the right column. */
export default function GardenView({ data, locale }: Props) {
  if (!data.narrow) return null
  const me = data.sessions?.find((s) => s.id === data.selectedId) as Picked | undefined
  return (
    <div className="zen-root zen-panel zen-pgarden">
      <Css />
      <nav className="zen-rtabs zen-prtabs" role="tablist">
        <button type="button" role="tab" className="zen-rtab" aria-selected="true">
          <span className="zen-kanji">息</span>
          <span className="zen-en">Pulse</span>
        </button>
        {KANJI.map(([kind, kanji, en]) => (
          <button
            key={kind}
            type="button"
            role="tab"
            className="zen-rtab"
            data-zen={`tab-${kind}`}
            aria-selected="false"
            disabled={!data.selectedId}
            onClick={() => data.onShowView(kind)}
          >
            <span className="zen-kanji">{kanji}</span>
            <span className="zen-en">{en}</span>
          </button>
        ))}
      </nav>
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
