import type React from "react"
import {
  type Ctx,
  type Diff,
  type Mode,
  type Pr,
  SIG_DOT,
  type Session,
  Style,
  elapsed,
  kfmt,
  lineCodes,
  root,
  signal,
  useNow,
  words,
} from "./shared.tsx"

interface Props {
  readonly data: {
    readonly id: string
    readonly title: string
    readonly branch?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly selected: boolean
    readonly cursor: boolean
    readonly stale: boolean
    readonly depth: number
    readonly pr?: Pr
    readonly diffStats?: Diff
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
    readonly sessions?: readonly Session[]
    readonly context?: Ctx | null
  }
  readonly mode: Mode
  readonly locale: string
}

/** A session as a line ticket: round line badge, title, status pill, branch and a mini track of its commits ahead. */
export default function LineTicket({ data, mode, locale }: Props) {
  const t = words(locale)
  const now = useNow(30_000)
  const me = data.sessions?.find((s) => s.id === data.id)
  const code = lineCodes(data.sessions).get(data.id) ?? "·"
  const sig = signal(data.statusKind, data.pr)
  const ahead = Math.min(me?.ahead ?? 0, 4)
  const dirty = (data.diffStats?.added ?? 0) + (data.diffStats?.removed ?? 0) > 0
  const eng = data.engineColor ?? "var(--sw-idle)"
  const stops: React.ReactNode[] = []
  for (let i = 0; i < ahead; i++) {
    if (i > 0) stops.push(<span key={`t${i}`} className="sw-mtrack" />)
    stops.push(<span key={`d${i}`} className="sw-mdot done" />)
  }
  if (dirty) {
    if (stops.length) stops.push(<span key="tw" className="sw-mtrack" />)
    stops.push(<span key="w" className="sw-mdot dirty" />)
  }
  if (data.pr) {
    if (stops.length) stops.push(<span key="tp" className="sw-mtrack" />)
    stops.push(<span key="p" className="sw-mdot pr" title={`PR #${data.pr.number}`} />)
  }
  return (
    <div {...root(mode, "sw-tw")} style={{ paddingLeft: 20 + Math.min(data.depth, 3) * 10 }}>
      <Style />
      <button
        type="button"
        className={`sw-ticket ${data.selected ? "sel" : ""} ${data.stale ? "stale" : ""}`}
        style={{ "--eng": eng } as React.CSSProperties}
        aria-current={data.selected || undefined}
        onClick={data.onSelect}
        onContextMenu={data.onMenu}
      >
        <div className="sw-ltop">
          <span className={`sw-bullet ${sig}`}>{code}</span>
          <span className="sw-ltitle" title={data.title}>
            {data.title}
          </span>
          <span className={`sw-pill ${sig}`}>
            {SIG_DOT[sig]} {t.status[sig]}
          </span>
        </div>
        <div className="sw-lsub">
          <span className="sw-lbranch">{data.branch || me?.repo || ""}</span>
          {stops.length > 0 && (
            <span className="sw-mini">
              {stops}
              {sig === "run" && <span className="sw-mtrain" />}
            </span>
          )}
        </div>
        {data.selected && (!!me?.since || !!data.context?.used || dirty) && (
          <div className="sw-stub">
            {!!me?.since && (
              <div>
                <small>{t.stubTime}</small>
                <b>{elapsed(me.since, now)}</b>
              </div>
            )}
            {!!data.context?.used && (
              <div>
                <small>{t.stubTokens}</small>
                <b>{kfmt(data.context.used)}</b>
              </div>
            )}
            {dirty && (
              <div>
                <small>{t.stubDiff}</small>
                <b style={{ color: "var(--sw-run)" }}>+{data.diffStats?.added}</b>
                <b style={{ color: "var(--sw-err)", marginLeft: 4 }}>−{data.diffStats?.removed}</b>
              </div>
            )}
          </div>
        )}
      </button>
    </div>
  )
}
