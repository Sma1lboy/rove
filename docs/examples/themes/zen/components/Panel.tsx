import React, { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import Pulse, { type PulseData } from "./Pulse.tsx"
import { Css, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly defaultNode: ReactNode
  readonly data: PulseData & {
    readonly views: readonly { kind: string; title: string; open: boolean }[]
    readonly activeView?: string
    readonly onShowView: (kind: string) => void
  }
}

/** The right column: the garden first, then Rove's views under their own names, one sliding hairline for all. */
export default function Panel({ data, defaultNode, locale }: Props) {
  const [tab, setTab] = useState("pulse")
  const bar = useRef<HTMLElement>(null)
  const [line, setLine] = useState({ x: 0, w: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: the underline is re-measured when the tab, the words or the tab count change.
  useLayoutEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (on) setLine({ x: on.offsetLeft, w: on.offsetWidth })
  }, [tab, locale, data.views.length])

  // A view Rove opened by itself (a file from the transcript, a diff from a row) takes the tab with it.
  useEffect(() => {
    if (data.activeView) setTab(data.activeView)
  }, [data.activeView])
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
          {words(locale).garden}
        </button>
        {data.views.map((v) => (
          <button
            key={v.kind}
            type="button"
            role="tab"
            className="zen-rtab"
            aria-selected={tab === v.kind}
            onClick={() => show(v.kind)}
          >
            {v.title}
          </button>
        ))}
        <span className="zen-underline" style={{ width: line.w, transform: `translateX(${line.x}px)` }} />
      </nav>
      {tab === "pulse" ? <Pulse data={data} locale={locale} /> : <div className="zen-rove">{defaultNode}</div>}
    </div>
  )
}
