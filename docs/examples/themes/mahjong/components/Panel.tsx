import React, { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import Table from "./Table.tsx"
import { CSS } from "./css.ts"
import { type EngineSessionInput, type EngineUsageInput, deriveTableSeats } from "./mahjong-seats.ts"
import { words } from "./words.ts"

interface SessionEntry extends EngineSessionInput {
  readonly id: string
  readonly title: string
  readonly onSelect?: () => void
}

interface ActivityEntry {
  readonly sessionId: string
  readonly kind: string
  readonly at: number
  readonly detail: string
}

interface Props {
  readonly locale?: string
  readonly mode?: "dark" | "light"
  readonly defaultNode: ReactNode
  readonly data: {
    readonly taskId: string
    readonly views: readonly { kind: string; title: string; open: boolean }[]
    readonly activeView?: string
    readonly onShowView: (kind: string) => void
    readonly sessions?: readonly SessionEntry[]
    readonly usage?: readonly EngineUsageInput[]
    readonly activity?: readonly ActivityEntry[]
  }
}

const shortTool = (name: string): string => name.split("__").pop() || name

export default function Panel({ data, defaultNode, locale, mode }: Props) {
  const w = words(locale)
  const [tab, setTab] = useState("mahjong")
  const bar = useRef<HTMLElement>(null)
  const [line, setLine] = useState({ x: 0, w: 0 })
  const prevActive = useRef(data.activeView)

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure underline when tab, locale, or view list changes.
  useLayoutEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (on) setLine({ x: on.offsetLeft, w: on.offsetWidth })
  }, [tab, locale, data.views.length])

  // Follow a view Rove opens programmatically on the current session without overriding a return to the table.
  useEffect(() => {
    if (data.activeView && data.activeView !== prevActive.current) setTab(data.activeView)
    prevActive.current = data.activeView
  }, [data.activeView])

  const show = (kind: string) => {
    setTab(kind)
    if (kind !== "mahjong") data.onShowView(kind)
  }

  const seats = useMemo(() => deriveTableSeats(data.sessions, data.usage), [data.sessions, data.usage])

  const liveTool = useMemo(() => {
    const list = data.activity ?? []
    for (let i = list.length - 1; i >= 0; i--) {
      const ev = list[i]
      if (!ev.kind.startsWith("tool") || !ev.detail) continue
      const session = (data.sessions ?? []).find((s) => s.id === ev.sessionId)
      return {
        tool: shortTool(ev.detail),
        sessionTitle: session?.title,
        engineName: session?.engineName,
        engineColor: session?.engineColor,
        onSelect: session?.onSelect,
      }
    }
    return null
  }, [data.activity, data.sessions])

  return (
    <div className="mj-root" data-mj-mode={mode ?? "dark"}>
      <style href="rove-theme-mahjong" precedence="default">
        {CSS}
      </style>
      <nav className="mj-tabs" ref={bar} role="tablist">
        <button
          type="button"
          role="tab"
          className="mj-tab"
          aria-selected={tab === "mahjong"}
          onClick={() => show("mahjong")}
        >
          <span className="mj-tab-pip" aria-hidden="true" />
          {w.tab}
        </button>
        {data.views.map((v) => (
          <button
            key={v.kind}
            type="button"
            role="tab"
            className="mj-tab"
            aria-selected={tab === v.kind}
            onClick={() => show(v.kind)}
          >
            {v.title}
          </button>
        ))}
        <span className="mj-underline" style={{ width: line.w, transform: `translateX(${line.x}px)` }} />
      </nav>
      {tab === "mahjong" ? (
        <div className="mj-body">
          <Table seats={seats} locale={locale} />
          <footer className="mj-footer">
            {liveTool ? (
              <button type="button" className="mj-live" onClick={() => liveTool.onSelect?.()}>
                <span className="mj-live-dot" style={{ background: liveTool.engineColor ?? "var(--mj-gold)" }} />
                <span className="mj-live-text">
                  {[liveTool.engineName, liveTool.sessionTitle, liveTool.tool].filter(Boolean).join(" · ")}
                </span>
              </button>
            ) : (
              <span className="mj-rules-line">{w.rulesLine}</span>
            )}
          </footer>
        </div>
      ) : (
        <div className="mj-rove">{defaultNode}</div>
      )}
    </div>
  )
}
