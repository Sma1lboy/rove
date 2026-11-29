import React, { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import Pulse, { type PulseData } from "./Pulse.tsx"
import { Css } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly defaultNode: ReactNode
  readonly data: PulseData & {
    readonly views: readonly { kind: string; title: string; open: boolean }[]
    readonly activeView?: string
    readonly onShowView: (kind: string) => void
  }
}

/** Rove's own views behind the mockup's kanji tabs; any further view keeps its own name. */
const KANJI: Record<string, [string, string]> = {
  diff: ["改", "diff"],
  files: ["文", "files"],
  quota: ["境", "context"],
}
const ORDER = ["diff", "files", "quota"]

/** The right column: the garden first, then Rove's views as more tabs under one sliding hairline. */
export default function Panel({ data, defaultNode, locale }: Props) {
  const [tab, setTab] = useState("pulse")
  const bar = useRef<HTMLElement>(null)
  const [line, setLine] = useState({ x: 0, w: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: the underline is re-measured when the tab, the words or the tab count change.
  useLayoutEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (on) setLine({ x: on.offsetLeft, w: on.offsetWidth })
  }, [tab, locale, data.views.length])

  const views = [...data.views].sort((a, b) => (ORDER.indexOf(a.kind) + 1 || 9) - (ORDER.indexOf(b.kind) + 1 || 9))
  const show = (kind: string) => {
    setTab(kind)
    if (kind !== "pulse") data.onShowView(kind)
  }
  return (
    <div className="zen-root zen-panel">
      <Css />
      <nav className="zen-rtabs" ref={bar} role="tablist">
        <button
          type="button"
          role="tab"
          className="zen-rtab"
          aria-selected={tab === "pulse"}
          onClick={() => show("pulse")}
        >
          <span className="zen-kanji">息</span>
          <span className="zen-en">Pulse</span>
        </button>
        {views.map((v) => {
          const k = KANJI[v.kind]
          return (
            <button
              key={v.kind}
              type="button"
              role="tab"
              className={k ? "zen-rtab" : "zen-rtab zen-rtab-more"}
              aria-selected={tab === v.kind}
              onClick={() => show(v.kind)}
            >
              {k && <span className="zen-kanji">{k[0]}</span>}
              <span className="zen-en">{k ? k[1] : v.title}</span>
            </button>
          )
        })}
        <span className="zen-underline" style={{ width: line.w, transform: `translateX(${line.x}px)` }} />
      </nav>
      {tab === "pulse" ? <Pulse data={data} locale={locale} /> : <div className="zen-rove">{defaultNode}</div>}
    </div>
  )
}
