import React from "react"
import { type BlockKind, NOW_AT, blockColor } from "./lanes.tsx"
import { type Activity, type Decision, type Session, toolKind } from "./shared.tsx"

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
