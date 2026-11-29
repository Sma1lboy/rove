import React, { type ReactNode } from "react"
import { Css, type Decision, type Session, arcsOn, root, useStore, words } from "./shared.tsx"

interface FrameProps {
  readonly data: {
    readonly narrow: boolean
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly railFolded: boolean
    readonly onToggleRail: () => void
    readonly pages: readonly {
      readonly id: string
      readonly label: string
      readonly active: boolean
      readonly onOpen: () => void
    }[]
    readonly sessions?: readonly Session[]
    readonly decisions?: readonly Decision[]
  }
  readonly defaultNode?: ReactNode
  readonly mode?: string
  readonly locale?: string
}

const Icon = ({ d, title }: { d: ReactNode; title: string }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
    <title>{title}</title>
    {d}
  </svg>
)

const stroke = { stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" } as const

/** The mockup's 42px strip left of the rail: all, waiting for you, handoff arcs, fold, Rove's pages, jump to the next wait. */
export default function Frame({ data, defaultNode, mode, locale }: FrameProps) {
  const w = words(locale)
  const arcs = useStore(arcsOn)
  if (data.narrow) return <>{defaultNode}</>
  const sessions = data.sessions ?? []
  const asked = new Set((data.decisions ?? []).map((d) => d.sessionId))
  const waiting = sessions.filter((s) => s.statusKind === "needs-input" || asked.has(s.id))
  const waitCount = Math.max(data.counts["waiting-on-you"] ?? 0, waiting.length)
  const next = () => {
    if (!waiting.length) return
    const at = waiting.findIndex((s) => s.selected)
    waiting[(at + 1) % waiting.length].onSelect()
  }
  return (
    <div className="swl-frame" {...root(mode)}>
      <Css />
      <nav className="swl-strip" aria-label={w.pages}>
        <button
          type="button"
          className="swl-sbtn"
          aria-pressed={!data.filter}
          title={w.all}
          onClick={() => data.onFilter(null)}
        >
          <Icon
            title={w.all}
            d={
              <>
                <rect x="2" y="2.5" width="5" height="5" rx="1.2" {...stroke} />
                <rect x="9" y="2.5" width="5" height="5" rx="1.2" {...stroke} />
                <rect x="2" y="9.5" width="5" height="4" rx="1.2" {...stroke} />
                <rect x="9" y="9.5" width="5" height="4" rx="1.2" {...stroke} />
              </>
            }
          />
        </button>
        <button
          type="button"
          className="swl-sbtn"
          aria-pressed={data.filter === "waiting-on-you"}
          title={w.waiting}
          onClick={() => data.onFilter(data.filter === "waiting-on-you" ? null : "waiting-on-you")}
        >
          <Icon
            title={w.waiting}
            d={
              <>
                <path d="M8 2.2v6.1l3.6 2.1" {...stroke} />
                <circle cx="8" cy="8" r="5.8" {...stroke} />
              </>
            }
          />
          {waitCount > 0 && <span className="swl-sbadge">{waitCount}</span>}
        </button>
        <button type="button" className="swl-sbtn" aria-pressed={arcs} title={w.arcs} onClick={() => arcsOn.set(!arcs)}>
          <Icon
            title={w.arcs}
            d={
              <>
                <circle cx="3.5" cy="4" r="1.8" {...stroke} />
                <circle cx="12.5" cy="12" r="1.8" {...stroke} />
                <path d="M5.3 4.5C9.5 4.5 6.5 11.5 10.7 11.5" {...stroke} />
              </>
            }
          />
        </button>
        <button
          type="button"
          className="swl-sbtn"
          aria-pressed={data.railFolded}
          title={w.foldRail}
          onClick={() => data.onToggleRail()}
        >
          <Icon
            title={w.foldRail}
            d={<path d="M2.5 5.5V3h2.5M13.5 5.5V3H11M2.5 10.5V13h2.5M13.5 10.5V13H11" {...stroke} />}
          />
        </button>
        {data.pages.length > 0 && <span className="swl-ssep" />}
        {data.pages.map((p) => (
          <button
            type="button"
            key={p.id}
            className="swl-sbtn swl-spage"
            aria-current={p.active ? "page" : undefined}
            title={p.label}
            onClick={p.onOpen}
          >
            {p.label.slice(0, 1)}
          </button>
        ))}
        <span className="swl-sspacer" />
        <button type="button" className="swl-sbtn" title={w.nextWait} disabled={!waiting.length} onClick={next}>
          <Icon
            title={w.nextWait}
            d={
              <path
                d="M8.5 2L3.5 9h4.2l-.7 5 5.5-7H8.2l.3-5z"
                stroke="var(--sw-wait)"
                strokeWidth="1.35"
                strokeLinejoin="round"
              />
            }
          />
        </button>
      </nav>
      <div className="swl-pagewrap">{defaultNode}</div>
    </div>
  )
}
