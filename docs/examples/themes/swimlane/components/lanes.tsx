import React, { type CSSProperties, useLayoutEffect, useRef, useState } from "react"
import {
  type Activity,
  type Decision,
  KIND_GLYPH,
  STATUS_GLYPH,
  type Session,
  type ToolKind,
  type Words,
  arcsOn,
  basename,
  repoName,
  span,
  statusColor,
  statusLook,
  took,
  toolKind,
  toolName,
  useStore,
} from "./shared.tsx"

/** Where NOW sits across a track, in percent: the mockup keeps a little room right of it. */
const NOW_AT = 96.5
const LANE_H = 36
/** More lanes than this fold into a "+N" row: the lanes that matter stay readable. */
const LANE_CAP = 12
const MORE_H = 28
const DIV_H = 19
/** Calls of one kind less than this apart read as one stretch of work. */
const RUN_GAP_MS = 30_000
/** A call whose result never came (a killed turn) is drawn this long. */
const LOST_MS = 10_000
/** Reasoning without an end runs to the session's next event, never longer than this. */
const MAX_THINK_MS = 5 * 60_000

type BlockKind = ToolKind | "think" | "wait" | "failed"

interface Block {
  readonly key: string
  readonly kind: BlockKind
  readonly from: number
  readonly to: number
  readonly label: string
  readonly live: boolean
  readonly event?: Activity
  readonly count?: number
}

interface Lane {
  readonly session: Session
  readonly blocks: readonly Block[]
}

function blocksOf(
  s: Session,
  events: readonly Activity[],
  asked: Decision | undefined,
  left: number,
  now: number,
  w: Words,
): Block[] {
  const out: Block[] = []
  events.forEach((e, i) => {
    if (e.kind !== "thinking") return
    const to = Math.min(e.endedAt ?? events[i + 1]?.at ?? e.at + LOST_MS, e.at + MAX_THINK_MS, now)
    if (to >= left)
      out.push({
        key: `think:${e.at}`,
        kind: "think",
        from: e.at,
        to,
        label: e.summary || w.thought,
        live: false,
        event: e,
      })
  })
  const end = (e: Activity, last: boolean) => e.endedAt ?? (last && s.statusKind === "running" ? now : e.at + LOST_MS)
  const tools = events.filter((e) => e.kind === "tool" || e.kind === "tool-failed")
  let i = 0
  while (i < tools.length) {
    const e = tools[i]
    const kind: BlockKind = e.kind === "tool-failed" ? "failed" : toolKind(e.detail)
    let j = i
    while (
      kind !== "failed" &&
      tools[j + 1]?.kind === "tool" &&
      toolKind(tools[j + 1].detail) === kind &&
      tools[j + 1].at - end(tools[j], false) < RUN_GAP_MS
    )
      j += 1
    const tail = tools[j]
    const live = tail.endedAt === undefined && j === tools.length - 1 && s.statusKind === "running"
    const from = Math.min(e.at, now)
    const to = Math.min(Math.max(end(tail, j === tools.length - 1), from), now)
    if (to >= left)
      out.push({
        key: `${e.at}:${i}`,
        kind,
        from,
        to,
        label: `${j > i ? `${j - i + 1}× ` : ""}${tail.summary ? basename(tail.summary) : toolName(tail.detail)}`,
        live,
        event: tail,
        count: j - i + 1,
      })
    i = j + 1
  }
  if (asked) out.push({ key: "decision", kind: "wait", from: asked.at, to: now, label: asked.question, live: true })
  else if (s.statusKind === "needs-input" || s.statusKind === "attention") {
    const from = s.since > 0 ? s.since : now
    out.push({
      key: "state",
      kind: s.statusKind === "needs-input" ? "wait" : "failed",
      from,
      to: now,
      label: s.statusKind === "needs-input" ? w.waiting : w.error,
      live: true,
    })
  }
  return out
}

function lanesOf(
  sessions: readonly Session[],
  activity: readonly Activity[],
  left: number,
  now: number,
  w: Words,
  decisions: readonly Decision[],
  cap: number | null,
): { groups: Map<string, Lane[]>; count: number } {
  const bySession = new Map<string, Activity[]>()
  for (const e of activity) {
    const list = bySession.get(e.sessionId) ?? []
    list.push(e)
    bySession.set(e.sessionId, list)
  }
  const all: { repo: string; lane: Lane; rank: number }[] = []
  for (const s of sessions) {
    const events = (bySession.get(s.id) ?? []).sort((a, b) => a.at - b.at)
    const asked = decisions.find((d) => d.sessionId === s.id)
    const blocks = blocksOf(s, events, asked, left, now, w)
    const moving = s.statusKind === "running" || s.statusKind === "needs-input" || !!asked
    // A lane for every session Rove reports activity for; an empty track says it did nothing in this window.
    if (!bySession.has(s.id) && !moving && !s.selected) continue
    const repo = repoName(s.repo) || w.ungrouped
    // Who keeps a lane when there are too many: the open session, then the ones that need you, run, or moved last.
    const latest = Math.max(0, ...blocks.map((b) => b.to))
    const rank =
      (s.selected ? 4e13 : 0) + (asked || s.statusKind === "needs-input" ? 2e13 : 0) + (moving ? 1e13 : 0) + latest
    all.push({ repo, lane: { session: s, blocks }, rank })
  }
  const keep = new Set(
    [...all]
      .sort((a, b) => b.rank - a.rank)
      .slice(0, cap ?? all.length)
      .map((l) => l.lane.session.id),
  )
  const groups = new Map<string, Lane[]>()
  for (const l of all) {
    if (!keep.has(l.lane.session.id)) continue
    const list = groups.get(l.repo) ?? []
    list.push(l.lane)
    groups.set(l.repo, list)
  }
  return { groups, count: all.length }
}

function StateIcon({ kind, w }: { kind: string; w: Words }) {
  const look = statusLook(kind, w).cls
  if (look === "running")
    return (
      <span className="swl-eq">
        <i />
        <i />
        <i />
      </span>
    )
  return <span style={{ color: statusColor(kind) }}>{STATUS_GLYPH[look]}</span>
}

const blockColor = (k: BlockKind) => (k === "failed" ? "var(--sw-error)" : `var(--sw-${k})`)
const blockInk = (k: BlockKind) => `var(--sw-pill-ink-${k === "failed" ? "error" : k})`

interface Tip {
  readonly x: number
  readonly y: number
  readonly block: Block
  readonly session: Session
}

/** One lane per session that moved in the window, grouped by workspace; a block per tool call; handoff arcs; NOW. */
export function Lanes(props: {
  sessions: readonly Session[]
  activity: readonly Activity[]
  now: number
  windowMs: number
  only: BlockKind | null
  decisions: readonly Decision[]
  w: Words
}) {
  const { sessions, activity, now, windowMs, only, w } = props
  const left = now - windowMs
  const x = (t: number) => ((Math.max(t, left) - left) / windowMs) * NOW_AT
  const [everyLane, setEveryLane] = useState(false)
  const { groups, count } = lanesOf(sessions, activity, left, now, w, props.decisions, everyLane ? null : LANE_CAP)
  const showArcs = useStore(arcsOn)
  const inner = useRef<HTMLDivElement>(null)
  const swim = useRef<HTMLDivElement>(null)
  const [trackW, setTrackW] = useState(0)
  const [tip, setTip] = useState<Tip | null>(null)
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const measure = () => setTrackW(Math.max(0, el.clientWidth - 158))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Lane centres, for the arcs: rows have fixed heights.
  const ys = new Map<string, number>()
  let y = 0
  for (const lanes of groups.values()) {
    y += DIV_H
    for (const lane of lanes) {
      ys.set(lane.session.id, y + LANE_H / 2)
      y += LANE_H
    }
  }
  const total = [...groups.values()].reduce((n, l) => n + l.length, 0)
  const capped = count > LANE_CAP
  if (capped) y += MORE_H
  const arcs = showArcs
    ? [...groups.values()]
        .flat()
        .filter((l) => l.session.parentId && ys.has(l.session.parentId) && (l.session.createdAt ?? 0) > left)
        .map((l) => {
          const s = l.session
          const at = s.createdAt ?? now
          const x1 = Math.max(4, (x(at) / 100) * trackW)
          const x2 = x1 + 16
          const y1 = (ys.get(s.parentId ?? "") ?? 0) + 9
          const y2 = ys.get(s.id) ?? 0
          const cy = y1 + (y2 - y1) * 0.55
          const parent = sessions.find((p) => p.id === s.parentId)
          return {
            key: s.id,
            d: `M ${x1} ${y1} C ${x1} ${cy}, ${x2 - 22} ${y2}, ${x2} ${y2}`,
            x1,
            y1,
            x2,
            y2,
            color: parent?.engineColor ?? "var(--sw-think)",
            hot: s.selected || !!parent?.selected,
          }
        })
    : []
  const grid = [1, 2, 3, 4].map((i) => <div key={i} className="swl-grid" style={{ left: `${(i / 5) * NOW_AT}%` }} />)

  return (
    <div className="swl-swim" ref={swim} onMouseLeave={() => setTip(null)}>
      <div className="swl-ruler">
        <div className="swl-gutter">
          <span>{w.lanes}</span>
          <span>{total}</span>
        </div>
        <div className="swl-rtrack">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="swl-tick" style={{ left: `${(i / 5) * NOW_AT}%` }}>
              -{span(windowMs * (1 - i / 5))}
            </div>
          ))}
          <div className="swl-nowpill">NOW</div>
        </div>
      </div>
      <div className="swl-lscroll">
        <div className="swl-linner" ref={inner} style={{ height: y || undefined }}>
          {total === 0 && <div className="swl-empty">{w.noLanes}</div>}
          {[...groups.entries()].map(([repo, lanes]) => {
            const live = lanes.filter((l) => l.session.statusKind === "running").length
            return (
              <React.Fragment key={repo}>
                <div className="swl-wsdiv">
                  <div className="n">
                    <span style={{ width: 5, height: 5, borderRadius: 2, background: "var(--sw-line-strong)" }} />
                    {repo}
                  </div>
                  <div className="f">
                    {lanes.length} {w.lanesUnit}
                    {live ? ` · ${live} ${w.liveUnit}` : ""}
                  </div>
                </div>
                {lanes.map(({ session: s, blocks }) => (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the lane's label is the keyboard's button; a click on the empty track is a shortcut
                  <div
                    key={s.id}
                    className="swl-lane"
                    aria-current={s.selected}
                    style={{ "--sw-eng": s.engineColor ?? "var(--sw-muted)" } as CSSProperties}
                    onClick={s.onSelect}
                  >
                    <button type="button" className="swl-llabel" onClick={s.onSelect} title={s.title}>
                      <span className="swl-ldot" />
                      <span className="swl-ltext">
                        <span className="swl-lname" style={{ display: "block" }}>
                          {s.title}
                        </span>
                        <span className="swl-lwt" style={{ display: "block" }}>
                          {s.worktree || s.branch || repo} · {s.engineName ?? ""}
                        </span>
                      </span>
                      <span className="swl-lico">
                        <StateIcon kind={s.statusKind} w={w} />
                      </span>
                    </button>
                    <div className="swl-ltrack">
                      {grid}
                      {blocks.map((b) => {
                        const l = x(b.from)
                        const r = Math.min(NOW_AT, x(b.to))
                        const wide = ((r - l) / 100) * trackW
                        return (
                          <button
                            type="button"
                            key={b.key}
                            className={`swl-blk k-${b.kind} ${b.live ? "live" : ""} ${only && only !== b.kind ? "dim" : ""}`}
                            style={
                              {
                                left: `${l}%`,
                                width: `${Math.max(0, r - l)}%`,
                                "--k": blockColor(b.kind),
                                "--ki": blockInk(b.kind),
                              } as CSSProperties
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              s.onSelect()
                            }}
                            onMouseEnter={(e) => {
                              const box = swim.current?.getBoundingClientRect()
                              if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, block: b, session: s })
                            }}
                            onMouseLeave={() => setTip(null)}
                          >
                            <span className="g">{KIND_GLYPH[b.kind]}</span>
                            {wide > 46 && <span className="t">{b.label}</span>}
                          </button>
                        )
                      })}
                      {blocks.some((b) => b.live && b.kind === "wait") ? (
                        <span className="swl-sonar" style={{ left: `${NOW_AT}%` }} />
                      ) : s.statusKind === "running" ? (
                        <span
                          className="swl-spark"
                          style={{ left: `${NOW_AT}%`, "--k": "var(--sw-success)" } as CSSProperties}
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
              </React.Fragment>
            )
          })}
          {arcs.length > 0 && (
            <svg className="swl-arcs" aria-hidden="true">
              {arcs.map((a) => (
                <g key={a.key} style={{ color: a.color }} opacity={a.hot ? 0.96 : 0.6}>
                  <path
                    d={a.d}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={a.hot ? 2.1 : 1.45}
                    strokeDasharray="4 3"
                  />
                  <circle cx={a.x1} cy={a.y1} r="2.8" fill="currentColor" />
                  <circle cx={a.x2} cy={a.y2} r="3.2" fill="var(--sw-ink)" stroke="currentColor" strokeWidth="1.6" />
                </g>
              ))}
            </svg>
          )}
          {capped && (
            <button type="button" className="swl-more-lanes" onClick={() => setEveryLane(!everyLane)}>
              {everyLane ? w.fewerLanes : w.moreLanes.replace("{n}", String(count - total))}
            </button>
          )}
          {total > 0 && <div className="swl-now" />}
        </div>
      </div>
      {tip && (
        <div
          className="swl-tip"
          style={
            {
              left: Math.min(tip.x + 14, (swim.current?.clientWidth ?? 600) - 260),
              top: Math.max(6, tip.y - 20),
              "--k": blockColor(tip.block.kind),
            } as CSSProperties
          }
        >
          <div className="swl-tip-head">
            <span className="swl-tip-type">
              {tip.block.kind === "think" ? w.thought : tip.block.event ? toolName(tip.block.event.detail) : w.waiting}
              {(tip.block.count ?? 1) > 1 ? ` ×${tip.block.count}` : ""}
            </span>
            <span>
              {new Date(tip.block.from).toLocaleTimeString([], { hour12: false })}
              {tip.block.live ? " → NOW" : ` · ${took(tip.block.to - tip.block.from)}`}
            </span>
          </div>
          <div className="swl-tip-title">{tip.session.title}</div>
          {(tip.block.event?.summary || !tip.block.event) && (
            <div className="swl-tip-cmd">{tip.block.event?.summary ?? tip.block.label}</div>
          )}
          <div className="swl-barcode" />
          <div className="swl-tip-hint">{w.tip}</div>
        </div>
      )}
    </div>
  )
}

const BINS = 60
const LAYERS = ["read", "write", "bash", "other", "wait"] as const

/** Calls per time slice, stacked by kind, and how many sessions were waiting on you then. */
export function Wave({
  sessions,
  activity,
  now,
  windowMs,
  decisions,
}: {
  sessions: readonly Session[]
  activity: readonly Activity[]
  now: number
  windowMs: number
  decisions: readonly Decision[]
}) {
  const left = now - windowMs
  const bins = Array.from({ length: BINS }, () => ({ read: 0, write: 0, bash: 0, other: 0, wait: 0, failed: 0 }))
  for (const e of activity) {
    if ((e.kind !== "tool" && e.kind !== "tool-failed") || e.at < left || e.at > now) continue
    const i = Math.min(BINS - 1, Math.floor(((e.at - left) / windowMs) * BINS))
    bins[i][e.kind === "tool-failed" ? "failed" : toolKind(e.detail)] += 1
  }
  // A session waits from its open question, or else from when it entered needs-input.
  for (const s of sessions) {
    const asked = decisions.find((d) => d.sessionId === s.id)?.at
    const from = asked ?? (s.statusKind === "needs-input" ? s.since : undefined)
    if (from === undefined) continue
    for (let i = 0; i < BINS; i++) if (left + ((i + 1) / BINS) * windowMs >= from) bins[i].wait += 1
  }
  const max = Math.max(4, ...bins.map((b) => b.read + b.write + b.bash + b.other + b.wait + b.failed))
  const W = 1000 * (NOW_AT / 100)
  const X = (i: number) => (i / (BINS - 1)) * W
  const Y = (v: number) => 40 - (v / max) * 36
  const cum = new Array<number>(BINS).fill(0)
  const paths = [...LAYERS, "failed" as const].map((k) => {
    const top = bins.map((b, i) => cum[i] + b[k])
    const d = `M ${top.map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" L ")} L ${[...cum]
      .map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`)
      .reverse()
      .join(" L ")} Z`
    top.forEach((v, i) => {
      cum[i] = v
    })
    return <path key={k} d={d} fill={blockColor(k)} fillOpacity={k === "wait" ? 0.5 : 0.44} />
  })
  const env = `M ${cum.map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" L ")}`
  return (
    <svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">
      {[1, 2].map((g) => (
        <line
          key={g}
          x1="0"
          x2="1000"
          y1={(40 / 3) * g}
          y2={(40 / 3) * g}
          stroke="var(--sw-line)"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {paths}
      <path
        d={env}
        fill="none"
        stroke="var(--sw-soft)"
        strokeOpacity="0.7"
        strokeWidth="1.2"
        vectorEffect="non-scaling-stroke"
      />
      <line x1={W} x2={W} y1="0" y2="40" stroke="var(--sw-wait)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
