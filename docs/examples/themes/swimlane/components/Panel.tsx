import React, { type CSSProperties, type ReactNode, useState } from "react"
import type { Entry } from "./Transcript.tsx"
import { Lanes } from "./lanes.tsx"
import {
  type Activity,
  Css,
  type Decision,
  KIND_GLYPH,
  type Session,
  type ToolKind,
  type Words,
  arcsOn,
  clock,
  engineGlyph,
  laneWindow,
  panelTab,
  root,
  took,
  toolKind,
  toolName,
  useNow,
  useStore,
  words,
} from "./shared.tsx"
import { Wave } from "./wave.tsx"

interface PanelProps {
  readonly data: {
    readonly taskId: string
    readonly title: string
    readonly engineId?: string
    readonly engineName?: string
    readonly engineFamily?: string
    readonly engineColor?: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly views: readonly { readonly kind: string; readonly title: string; readonly open?: boolean }[]
    readonly activeView?: string
    readonly onShowView?: (kind: string) => void
    /** Drawn as a phone view by `session.body`. */
    readonly narrow?: boolean
    readonly sessions?: readonly Session[]
    readonly activity?: readonly Activity[]
    readonly transcript?: readonly Entry[]
    readonly decisions?: readonly Decision[]
  }
  readonly defaultNode?: ReactNode
  readonly mode?: string
  readonly locale?: string
}

const WINDOWS = [
  { label: "5m", ms: 5 * 60_000 },
  { label: "15m", ms: 15 * 60_000 },
  { label: "30m", ms: 30 * 60_000 },
  { label: "1h", ms: 60 * 60_000 },
] as const

/** The selected session's calls, newest first, each bar from its start to its result. */
function Trace({ data, w }: { data: PanelProps["data"]; w: Words }) {
  const calls = (data.transcript ?? []).flatMap((e) => e.tools.map((t) => ({ ...t, at: e.at }))).filter((c) => c.at > 0)
  const first = calls[0]?.at ?? 0
  const last = Math.max(0, ...calls.map((c) => c.endedAt ?? c.at))
  const total = Math.max(60_000, last - first)
  return (
    <div className="swl-sub">
      <div className="swl-wf-head">
        <div>
          {engineGlyph(data)} {data.title} · {w.trace}
        </div>
        <span>
          {calls.length} {w.calls}
        </span>
      </div>
      {calls.length === 0 && <div className="swl-empty">{w.traceEmpty}</div>}
      {calls
        .slice(-80)
        .reverse()
        .map((c) => {
          const kind: ToolKind | "failed" = c.failed ? "failed" : toolKind(c.name)
          return (
            <div
              key={c.id}
              className="swl-wf"
              style={{ "--k": kind === "failed" ? "var(--sw-error)" : `var(--sw-${kind})` } as CSSProperties}
            >
              <div className="swl-wf-top">
                <span className="ty">
                  {KIND_GLYPH[kind]} {toolName(c.name)}
                </span>
                <b>{c.summary}</b>
                <span className="at">
                  {c.endedAt ? `${took(c.endedAt - c.at)} · ` : ""}
                  {clock(c.at, true)}
                </span>
              </div>
              <div className="swl-wf-bar">
                <i
                  style={{
                    left: `${((c.at - first) / total) * 100}%`,
                    width: `${(((c.endedAt ?? c.at) - c.at) / total) * 100}%`,
                  }}
                />
              </div>
            </div>
          )
        })}
    </div>
  )
}

/** The right column: Swimlane, Trace and Rove's own views as tabs; a time window, a legend, the lanes, the wave. */
export function Panel({ data, defaultNode, mode, locale }: PanelProps) {
  const w = words(locale)
  const picked = useStore(panelTab)
  // A phone shows the lanes and the trace; Diff leaves them for Rove's view, the rest are in the bar's menu.
  const tab = data.narrow && picked !== "trace" ? "swimlane" : picked
  const windowMs = useStore(laneWindow)
  const arcs = useStore(arcsOn)
  const [paused, setPaused] = useState<number | null>(null)
  const [only, setOnly] = useState<ToolKind | "think" | "wait" | "failed" | null>(null)
  const ticking = useNow(windowMs <= 5 * 60_000 ? 2000 : 5000)
  const now = paused ?? ticking
  const sessions = data.sessions ?? []
  const activity = data.activity ?? []
  const own = tab === "swimlane" || tab === "trace"
  // A Rove view the frame shows on its own when its tab is picked.
  const pick = (kind: string) => {
    panelTab.set(kind)
    if (kind !== "swimlane" && kind !== "trace") data.onShowView?.(kind)
  }
  const views = data.narrow ? [] : data.views.filter((v) => v.kind !== "diff")
  const style = { "--sw-eng": data.engineColor ?? "var(--sw-claude)" } as CSSProperties
  const legend: { kind: ToolKind | "think" | "wait" | "failed"; label: string }[] = [
    { kind: "read", label: w.read },
    { kind: "write", label: w.write },
    { kind: "bash", label: w.bash },
    { kind: "think", label: w.think },
    { kind: "other", label: w.other },
    { kind: "wait", label: w.waiting },
    { kind: "failed", label: w.failed },
  ]
  let newest: Activity[] = []
  for (const e of activity) if (e.kind.startsWith("tool")) newest = [e, ...newest].slice(0, 2)
  const title = (id: string) => sessions.find((s) => s.id === id)?.title ?? id.slice(0, 6)
  const active = sessions.filter((s) => s.statusKind === "running" || s.statusKind === "busy").length
  const asked = new Set((data.decisions ?? []).map((d) => d.sessionId))
  const waiting = sessions.filter((s) => s.statusKind === "needs-input" || asked.has(s.id)).length

  return (
    <div className={`swl-stage ${data.narrow ? "swl-narrow" : ""}`} {...root(mode)} style={style}>
      <Css />
      <div className="swl-shead">
        <div className="swl-stabs" role="tablist">
          <button type="button" className="swl-stab" aria-pressed={tab === "swimlane"} onClick={() => pick("swimlane")}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2 4h5M9 4h5M2 8h8M12 8h2M2 12h4M8 12h6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            Swimlane
          </button>
          <button type="button" className="swl-stab" aria-pressed={tab === "trace"} onClick={() => pick("trace")}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2 3.5h4M5 8h6M9 12.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            {w.trace}
          </button>
          {(!data.narrow || data.onShowView) && (
            <button
              type="button"
              className="swl-stab"
              aria-pressed={tab === "diff"}
              disabled={!data.taskId}
              onClick={() => pick("diff")}
            >
              Diff {data.diffStats && data.diffStats.added > 0 && <span className="g">+{data.diffStats.added}</span>}
            </button>
          )}
          {views.map((v) => (
            <button
              type="button"
              key={v.kind}
              className="swl-stab"
              aria-pressed={tab === v.kind}
              onClick={() => pick(v.kind)}
            >
              {v.title}
            </button>
          ))}
        </div>
        {tab === "swimlane" && (
          <div className="swl-sctl">
            <button
              type="button"
              className="swl-chip swl-arcs-btn"
              aria-pressed={arcs}
              onClick={() => arcsOn.set(!arcs)}
            >
              {w.arcs}
            </button>
            <fieldset className="swl-seg2">
              {WINDOWS.map((o) => (
                <button
                  type="button"
                  key={o.label}
                  aria-pressed={o.ms === windowMs}
                  onClick={() => laneWindow.set(o.ms)}
                >
                  {o.label}
                </button>
              ))}
            </fieldset>
            <button
              type="button"
              className={`swl-live ${paused ? "paused" : ""}`}
              onClick={() => setPaused(paused ? null : Date.now())}
            >
              <i />
              {paused ? w.paused : w.live}
            </button>
          </div>
        )}
      </div>
      {tab === "swimlane" && (
        <>
          <div className="swl-legend">
            {legend.map((l) => (
              <button
                type="button"
                key={l.kind}
                className="swl-leg"
                aria-pressed={only === l.kind}
                onClick={() => setOnly(only === l.kind ? null : l.kind)}
              >
                <i style={{ background: l.kind === "failed" ? "var(--sw-error)" : `var(--sw-${l.kind})` }} />
                {l.label}
              </button>
            ))}
            <span className="swl-clock">
              NOW <b>{clock(now, true)}</b>
            </span>
          </div>
          <Lanes
            sessions={sessions}
            activity={activity}
            now={now}
            windowMs={windowMs}
            only={only}
            decisions={data.decisions ?? []}
            w={w}
          />
          <div className="swl-dock2">
            <div className="swl-seis">
              <div className="swl-seis-meta">
                <div className="swl-seis-label">{w.wave}</div>
                <div className="swl-seis-stats">
                  <span>{active}</span> active · <b>{waiting}</b> {w.waitWord}
                </div>
              </div>
              <Wave
                sessions={sessions}
                activity={activity}
                now={now}
                windowMs={windowMs}
                decisions={data.decisions ?? []}
              />
            </div>
            <div className="swl-ticker">
              <span className="swl-ticker-tag">{w.stream}</span>
              <span className="swl-ticker-text">
                {newest.length === 0 && w.noStream}
                {newest.map((e, i) => (
                  <React.Fragment key={`${e.sessionId}:${e.at}`}>
                    {i > 0 && " · "}
                    <b>{title(e.sessionId)}</b> {toolName(e.detail)} {e.summary && <code>{e.summary}</code>}
                  </React.Fragment>
                ))}
              </span>
            </div>
          </div>
        </>
      )}
      {tab === "trace" && <Trace data={data} w={w} />}
      {!own && <div className="swl-rove">{defaultNode}</div>}
    </div>
  )
}

/** The lanes as a phone pane of their own (`package.view`), with or without a session open. On a desktop the right panel has them. */
export function LanesView({ data, mode, locale }: { data: LanesViewData; mode?: string; locale?: string }) {
  if (!data.narrow) return null
  const s = data.sessions?.find((x) => x.selected)
  return (
    <div className="swl-centre swl-narrow" {...root(mode)} style={{ flex: 1, minHeight: 0 }}>
      <Css />
      <Panel
        data={{
          taskId: s?.id ?? "",
          title: s?.title ?? "",
          engineName: s?.engineName,
          engineFamily: s?.engineFamily,
          engineColor: s?.engineColor,
          views: [],
          onShowView: data.onShowView,
          narrow: true,
          sessions: data.sessions,
          activity: data.activity,
          decisions: data.decisions,
          transcript: s ? data.transcript : [],
        }}
        mode={mode}
        locale={locale}
      />
    </div>
  )
}

interface LanesViewData {
  readonly narrow: boolean
  /** Rove's view of the selected session, leaving the lanes. */
  readonly onShowView: (kind: string) => void
  readonly sessions?: readonly Session[]
  readonly activity?: readonly Activity[]
  readonly decisions?: readonly Decision[]
  readonly transcript?: readonly Entry[]
}

export default Panel
