/** Where each stone of zen's garden goes, and what each engine event does to it. No drawing here. */
import { type State, look, stateOf } from "./shared.tsx"

export interface GardenSession {
  readonly id: string
  readonly title: string
  readonly repo?: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly state?: State
  /** When it entered its status (ms epoch). */
  readonly since?: number
  readonly selected: boolean
  readonly onSelect: () => void
}
/** What the engine did, as `activity` hands it over. */
type Activity = readonly { sessionId: string; kind: string; at: number }[]

export interface Stone {
  s: GardenSession
  status: string
  x: number
  y: number
  /** When the session last did anything (ms epoch; 0 when unknown). */
  lastAt: number
  /** Subagents it started and has not heard back from. */
  subagents: number
}
/** A repo's cell: its centre, and the half-axes of the ring a session reaches after a day of quiet. */
export interface Cell {
  cx: number
  cy: number
  rx: number
  ry: number
}
export const PAD_X = 34
const PAD_TOP = 52
export const PAD_BOT = 36

const hash = (id: string) => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

export const HOUR = 3_600_000
/** The share of a cell's radius a session has drifted after `ms` of quiet: 0 at the centre now, 1 after a day. */
export const drift = (ms: number) =>
  Math.min(1, Math.log1p(Math.max(0, ms) / 60_000) / Math.log1p((24 * HOUR) / 60_000))
/** A ripple per kind of engine event: its pigment and how far it carries. A finished tool call makes none, its start did. */
export const RIPPLES: Record<string, { color?: string; strength: number; max: number }> = {
  tool: { strength: 1, max: 120 },
  "tool-pre": { strength: 1, max: 120 },
  "tool-failed": { color: "ERR", strength: 1.2, max: 140 },
  "turn-failed": { color: "ERR", strength: 1.5, max: 190 },
  "awaiting-input": { color: "WAIT", strength: 1.3, max: 170 },
  "turn-complete": { strength: 1.7, max: 230 },
  "subagent-start": { strength: 0.8, max: 90 },
}

/** What `activity` says of each session: when it last did anything, and how many subagents are still out. */
function digest(activity: Activity) {
  const lastAt = new Map<string, number>()
  const subagents = new Map<string, number>()
  for (const e of activity) {
    lastAt.set(e.sessionId, Math.max(lastAt.get(e.sessionId) ?? 0, e.at))
    const out = subagents.get(e.sessionId) ?? 0
    if (e.kind === "subagent-start") subagents.set(e.sessionId, out + 1)
    else if (e.kind === "subagent-stop") subagents.set(e.sessionId, Math.max(0, out - 1))
    else if (e.kind === "turn-start" || e.kind === "turn-complete" || e.kind === "session-end")
      subagents.set(e.sessionId, 0)
  }
  return { lastAt, subagents }
}

/**
 * Each repo gets a cell of the field. In it a session sits as far from the centre as it has been quiet: one at work
 * is at the centre, one untouched for a day at the edge. Its bearing only keeps it apart from the others.
 */
export function layout(sessions: readonly GardenSession[], activity: Activity, w: number, h: number, now: number) {
  const { lastAt, subagents } = digest(activity)
  const byRepo = new Map<string, GardenSession[]>()
  for (const s of sessions) {
    const k = s.repo ?? "—"
    byRepo.set(k, [...(byRepo.get(k) ?? []), s])
  }
  let repos = [...byRepo.entries()].sort((a, b) => b[1].length - a[1].length)
  if (repos.length > 6) repos = [...repos.slice(0, 5), ["…", repos.slice(5).flatMap((r) => r[1])]]
  const k = Math.max(1, repos.length)
  const cols = k <= 2 ? k : k <= 4 ? 2 : 3
  const rows = Math.ceil(k / cols)
  const cw = (w - PAD_X * 2) / cols
  const ch = (h - PAD_TOP - PAD_BOT) / rows
  const stones: Stone[] = []
  const cells: Cell[] = []
  const labels: { name: string; x: number; y: number }[] = []
  repos.forEach(([name, list], ci) => {
    const cx = PAD_X + (ci % cols) * cw + cw / 2
    const cy = PAD_TOP + Math.floor(ci / cols) * ch + ch / 2
    labels.push({ name: name.toUpperCase(), x: cx, y: PAD_TOP + Math.floor(ci / cols) * ch - 4 })
    const cell = { cx, cy, rx: cw * 0.45, ry: ch * 0.43 }
    cells.push(cell)
    // Bearings are shared out evenly in a fixed order, so two sessions equally quiet never land on one spot.
    const ordered = [...list].sort((a, b) => a.id.localeCompare(b.id))
    for (const [i, s] of ordered.entries()) {
      const last = Math.max(lastAt.get(s.id) ?? 0, s.since ?? 0)
      // A session with no time on record sits on the day ring: nothing says it moved lately.
      const quiet = last ? drift(now - last) : 1
      // With company, "now" is a small ring, not a point: several sessions at work must not pile up.
      const r = ordered.length > 1 ? 0.14 + 0.86 * quiet : quiet
      const a = ((i + 0.5) / ordered.length) * 6.283 + hash(name) * 6.283
      stones.push({
        s,
        status: look(stateOf(s.state, s.statusKind), s.statusKind),
        x: cx + Math.cos(a) * r * cell.rx,
        y: cy + Math.sin(a) * r * cell.ry,
        lastAt: last,
        subagents: subagents.get(s.id) ?? 0,
      })
    }
  })
  return { stones, labels, cells }
}
