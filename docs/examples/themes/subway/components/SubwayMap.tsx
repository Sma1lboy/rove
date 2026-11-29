import type React from "react"
import { useLayoutEffect, useRef, useState } from "react"

interface Session {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly branch?: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly ahead?: number
  readonly pr?: { readonly number: number; readonly state: string }
  readonly selected: boolean
  readonly onSelect: () => void
}

interface SubwayMapProps {
  readonly data: {
    readonly taskId: string
    readonly index: number
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly pr?: { readonly number: number; readonly state: string }
    readonly commits?: readonly { readonly sha: string; readonly subject: string }[]
    readonly sessions?: readonly Session[]
  }
  readonly defaultNode: React.ReactNode
  readonly mode: "dark" | "light"
}

const SIGNAL: Record<string, { label: string; color: string }> = {
  running: { label: "running", color: "var(--success)" },
  "needs-input": { label: "needs you", color: "var(--warning)" },
  attention: { label: "stopped", color: "var(--error)" },
  unseen: { label: "done", color: "var(--info)" },
  busy: { label: "busy", color: "var(--muted)" },
  idle: { label: "idle", color: "var(--subtle)" },
}

const CSS = `
.sw-panel { display:flex; flex-direction:column; flex:1; min-height:0; }
.sw-top { flex:0 1 auto; max-height:64%; overflow:auto; border-bottom:var(--hairline) solid var(--line); background:var(--surface); }
.sw-bar { all:unset; box-sizing:border-box; cursor:pointer; display:flex; align-items:center; gap:8px; width:100%; padding:8px 12px; font:700 10.5px/1 var(--mono); letter-spacing:.12em; text-transform:uppercase; color:var(--muted); }
.sw-bar i { width:9px; height:9px; border-radius:50%; background:var(--sw-line); }
.sw-bar span:last-child { margin-left:auto; letter-spacing:0; }
.sw-map { display:block; margin:0 10px; border-radius:var(--radius-sm); outline:1px solid var(--line); background:
  linear-gradient(var(--sw-grid) 1px, transparent 1px) 0 0 / 24px 24px,
  linear-gradient(90deg, var(--sw-grid) 1px, transparent 1px) 0 0 / 24px 24px, var(--sw-bg); }
.sw-map text { font:600 10px var(--mono); fill:var(--ink); }
.sw-map .sw-dim { fill:var(--muted); font-weight:400; font-size:9px; }
.sw-map .sw-sibling { cursor:pointer; }
.sw-map .sw-sibling:hover text { fill:var(--accent); }
.sw-map .sw-train { animation:sw-pulse 1.6s ease-in-out infinite; transform-box:fill-box; transform-origin:center; }
.sw-stops { list-style:none; margin:0; padding:8px 12px 12px 22px; font:400 11px/1.9 var(--mono); color:var(--ink); border-left:3px solid var(--sw-line); margin-left:22px; margin-top:10px; margin-bottom:12px; }
.sw-stops li { position:relative; display:flex; gap:8px; white-space:nowrap; }
.sw-stops li::before { content:""; position:absolute; left:-19.5px; top:6px; width:6px; height:6px; border-radius:50%; background:var(--surface); border:2px solid var(--sw-line); }
.sw-stops .sw-sha { color:var(--muted); }
.sw-stops .sw-subject { overflow:hidden; text-overflow:ellipsis; }
.sw-stops .sw-wip::before { border-style:dashed; }
@keyframes sw-pulse { 0%,100% { transform:scale(1); opacity:1; } 50% { transform:scale(1.5); opacity:.55; } }
@media (prefers-reduced-motion: reduce) { .sw-map .sw-train { animation:none; } }
`

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(480)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    setWidth(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/**
 * The selected session's branch as a subway line above the panel. The base branch is the trunk, each commit
 * ahead of it a station, uncommitted work a dashed stretch still being laid, and a pull request the interchange
 * back onto the trunk. The repo's other sessions run under it as their own lines; click one to switch to it.
 */
export default function SubwayMap({ data, defaultNode, mode }: SubwayMapProps) {
  const [open, setOpen] = useState(true)
  const [ref, measured] = useWidth()
  // The panel can show several columns; one map is enough.
  if (data.index > 0) return defaultNode

  const width = Math.max(260, measured - 20)
  const line = data.engineColor ?? "var(--accent)"
  const commits = [...(data.commits ?? [])].reverse()
  const siblings = (data.sessions ?? []).filter((s) => !s.selected && s.repo === data.repo)
  const signal = SIGNAL[data.statusKind] ?? SIGNAL.idle
  const dirty = data.diffStats && data.diffStats.added + data.diffStats.removed > 0

  const trunkY = 36
  const lineY = 104
  const drop = lineY - trunkY
  const left = 44
  const startX = left + drop
  const endX = width - 40 - drop
  // Stations share the straight stretch; the dashed stretch of uncommitted work takes one more place.
  const places = commits.length + (dirty ? 1 : 0)
  const step = places > 1 ? (endX - startX) / (places - 1) : 0
  const stationX = (i: number) => (places > 1 ? startX + i * step : (startX + endX) / 2)
  const lastCommitX = commits.length > 0 ? stationX(commits.length - 1) : startX
  const tipX = places > 0 ? stationX(places - 1) : startX
  const labelled = step === 0 || step >= 46
  const siblingTop = lineY + 58
  const height = siblingTop + siblings.length * 30 + (siblings.length > 0 ? 6 : -18)

  return (
    <div className="sw-panel" style={{ "--sw-line": line } as React.CSSProperties}>
      <style href="rove-theme-subway" precedence="default">
        {CSS}
      </style>
      <div
        className="sw-top"
        ref={ref}
        style={
          {
            // Enamel by day, a night map after dark.
            "--sw-bg":
              mode === "light"
                ? "color-mix(in srgb, var(--info) 3%, var(--surface))"
                : "color-mix(in srgb, var(--info) 5%, var(--paper))",
            "--sw-grid": "color-mix(in srgb, var(--ink) 5%, transparent)",
          } as React.CSSProperties
        }
      >
        <button type="button" className="sw-bar" aria-expanded={open} onClick={() => setOpen(!open)}>
          <i />
          <span>Line map{data.repo ? ` · ${data.repo}` : ""}</span>
          <span>{open ? "▴" : "▾"}</span>
        </button>
        {open && (
          <>
            <svg className="sw-map" width={width} height={height} role="img" aria-label={`Branch map of ${data.title}`}>
              {/* The trunk: the base branch. */}
              <line
                x1={14}
                y1={trunkY}
                x2={width - 14}
                y2={trunkY}
                stroke="var(--line-active)"
                strokeWidth={6}
                strokeLinecap="round"
              />
              <text x={18} y={trunkY - 12} className="sw-dim">
                base
              </text>
              <circle cx={left} cy={trunkY} r={5} fill="var(--sw-bg)" stroke="var(--line-active)" strokeWidth={2.5} />

              {/* The branch leaves the trunk at 45°, runs level through its stations. */}
              <path
                d={`M${left} ${trunkY} L${startX} ${lineY} L${lastCommitX} ${lineY}`}
                fill="none"
                stroke={line}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {dirty && (
                <path
                  d={`M${lastCommitX} ${lineY} L${tipX} ${lineY}`}
                  fill="none"
                  stroke={line}
                  strokeWidth={5}
                  strokeDasharray="2 8"
                  strokeLinecap="round"
                />
              )}
              {data.pr && (
                <>
                  <path
                    d={`M${tipX} ${lineY} L${endX} ${lineY} L${endX + drop} ${trunkY}`}
                    fill="none"
                    stroke={line}
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={data.pr.state === "merged" ? undefined : "10 6"}
                  />
                  <circle
                    cx={endX + drop}
                    cy={trunkY}
                    r={8}
                    fill="var(--sw-bg)"
                    stroke="var(--ink)"
                    strokeWidth={2.5}
                  />
                  <circle cx={endX + drop} cy={trunkY} r={3.5} fill={line} />
                  <text x={endX + drop} y={trunkY - 14} textAnchor="end">
                    PR #{data.pr.number} · {data.pr.state}
                  </text>
                </>
              )}
              {commits.map((commit, i) => (
                <g key={commit.sha}>
                  <circle cx={stationX(i)} cy={lineY} r={5.5} fill="var(--sw-bg)" stroke={line} strokeWidth={2.5}>
                    <title>
                      {commit.sha} {commit.subject}
                    </title>
                  </circle>
                  {labelled && (
                    <text x={stationX(i)} y={lineY + 20} textAnchor="middle" className="sw-dim">
                      {commit.sha}
                    </text>
                  )}
                </g>
              ))}
              {dirty && (
                <text x={tipX} y={lineY + 20} textAnchor="middle" className="sw-dim">
                  +{data.diffStats?.added} −{data.diffStats?.removed}
                </text>
              )}
              {/* The train: where the session is now, in its status colour. */}
              <circle
                cx={tipX}
                cy={lineY}
                r={9}
                fill={signal.color}
                opacity={0.25}
                className={data.statusKind === "running" ? "sw-train" : undefined}
              />
              <circle cx={tipX} cy={lineY} r={4.5} fill={signal.color} stroke="var(--sw-bg)" strokeWidth={1.5} />
              <text x={startX} y={lineY - 14}>
                {clip(data.branch ?? data.title, Math.floor((width - startX - 90) / 6.2))}
              </text>
              <text x={width - 16} y={lineY - 14} textAnchor="end" style={{ fill: signal.color }}>
                {signal.label}
              </text>

              {/* The repo's other sessions: parallel lines, a tick per commit ahead. */}
              {siblings.map((s, i) => {
                const y = siblingTop + i * 30
                const sig = SIGNAL[s.statusKind] ?? SIGNAL.idle
                const color = s.engineColor ?? "var(--muted)"
                const x1 = width * 0.56
                const x2 = width - 30
                const ticks = Math.min(s.ahead ?? 0, 10)
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the rail is the keyboard path to a session
                  <g key={s.id} className="sw-sibling" onClick={s.onSelect}>
                    <title>{s.title}</title>
                    <rect x={0} y={y - 14} width={width} height={28} fill="transparent" />
                    <circle cx={22} cy={y} r={4} fill={color} />
                    <text x={34} y={y + 3.5} style={{ fontWeight: 400 }}>
                      {clip(s.title, Math.floor((x1 - 44) / 6.2))}
                    </text>
                    <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth={3} strokeLinecap="round" />
                    {Array.from({ length: ticks }, (_, t) => (
                      <circle
                        // biome-ignore lint/suspicious/noArrayIndexKey: a tick's place is its identity
                        key={t}
                        cx={x1 + ((t + 1) * (x2 - x1)) / (ticks + 1)}
                        cy={y}
                        r={3}
                        fill="var(--sw-bg)"
                        stroke={color}
                        strokeWidth={1.5}
                      />
                    ))}
                    <circle
                      cx={x2}
                      cy={y}
                      r={5}
                      fill={sig.color}
                      stroke="var(--sw-bg)"
                      strokeWidth={1.5}
                      className={s.statusKind === "running" ? "sw-train" : undefined}
                    />
                    {s.pr && (
                      <text x={x2 - 10} y={y - 7} textAnchor="end" className="sw-dim">
                        #{s.pr.number}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>
            {places > 0 && (
              <ol className="sw-stops" reversed>
                {dirty && (
                  <li className="sw-wip">
                    <span className="sw-sha">laying</span>
                    <span className="sw-subject">
                      uncommitted, +{data.diffStats?.added} −{data.diffStats?.removed}
                    </span>
                  </li>
                )}
                {[...commits].reverse().map((commit) => (
                  <li key={commit.sha}>
                    <span className="sw-sha">{commit.sha}</span>
                    <span className="sw-subject">{commit.subject}</span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>{defaultNode}</div>
    </div>
  )
}
