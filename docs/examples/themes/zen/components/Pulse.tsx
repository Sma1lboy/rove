import React, { useState } from "react"
import Garden, { type GardenSession } from "./Garden.tsx"
import { hm, kilo, span, statusWord, verb, words, zenStatus } from "./shared.tsx"

interface Session extends GardenSession {
  readonly since?: number
  readonly engineColor?: string
  readonly createdAt?: number
}
export interface PulseData {
  readonly taskId: string
  readonly branch?: string
  readonly repo?: string
  readonly engineColor?: string
  readonly diffStats?: { readonly added: number; readonly removed: number }
  readonly pr?: { readonly number: number; readonly state: string }
  readonly sessions?: readonly Session[]
  readonly activity?: readonly { sessionId: string; kind: string; at: number; detail: string; summary?: string }[]
  readonly transcript?: readonly {
    at: number
    tools: readonly { id: string; name: string; summary: string; failed: boolean }[]
  }[]
  readonly context?: { percent: number | null; used: number; window: number | null } | null
}

interface Trace {
  key: string
  at: number
  verb: string
  detail: string
  color: string
}

const CAP = 12
const URGENCY: Record<string, number> = { "needs-input": 0, attention: 1, running: 2, unseen: 3, busy: 4, idle: 5 }

/** The garden draws at most CAP stones: the selected one, then the most urgent, then the most recently changed. */
function capStones(sessions: readonly Session[], selectedId: string) {
  if (sessions.length <= CAP) return { shown: sessions, rest: 0 }
  const ranked = [...sessions].sort(
    (a, b) =>
      Number(b.id === selectedId) - Number(a.id === selectedId) ||
      (URGENCY[a.statusKind] ?? 6) - (URGENCY[b.statusKind] ?? 6) ||
      (b.since ?? 0) - (a.since ?? 0),
  )
  return { shown: ranked.slice(0, CAP), rest: sessions.length - CAP }
}

/** The garden, three stat cells over a diff-ratio hairline, and the trace of real tool calls. */
export default function Pulse({ data, locale }: { data: PulseData; locale?: string }) {
  const w = words(locale)
  const [scope, setScope] = useState<"session" | "global">("session")
  const [hovered, setHovered] = useState<GardenSession | null>(null)
  const sessions = data.sessions ?? []
  const me = sessions.find((s) => s.id === data.taskId)
  const running = sessions.filter((s) => s.statusKind === "running").length
  const waiting = sessions.filter((s) => s.statusKind === "needs-input").length

  const elapsed = me?.createdAt ? span(Date.now() - me.createdAt) : null
  const ctx = data.context ? kilo(data.context.used) : null
  const add = data.diffStats?.added ?? 0
  const rem = data.diffStats?.removed ?? 0
  const total = add + rem

  // Only the cells Rove has a number for: an idle session without context or changes shows fewer, never "—".
  const cells = [
    elapsed && (
      <div key="elapsed" className="zen-mcell">
        <div className="zen-mlabel">{w.elapsed}</div>
        <div className="zen-mval">
          {elapsed.n}
          <span className="zen-msub">{elapsed.u}</span>
        </div>
      </div>
    ),
    ctx && (
      <div key="ctx" className="zen-mcell">
        <div className="zen-mlabel">{w.ctx}</div>
        <div className="zen-mval">
          {ctx.n}
          {ctx.u && <span className="zen-msub">{ctx.u}</span>}
        </div>
      </div>
    ),
    total > 0 && (
      <div key="lines" className="zen-mcell">
        <div className="zen-mlabel">{w.lines}</div>
        <div className="zen-mval">
          <span className="zen-add">+{add}</span>
          <span className="zen-rem">−{rem}</span>
        </div>
      </div>
    ),
  ].filter(Boolean)
  const { shown, rest } = capStones(sessions, data.taskId)

  const traces: Trace[] =
    scope === "session"
      ? (data.transcript ?? [])
          .flatMap((e) =>
            e.tools.map((t) => ({
              key: t.id,
              at: e.at,
              verb: verb(t.name),
              detail: t.summary,
              color: t.failed ? "var(--z-err)" : (data.engineColor ?? "var(--z-ink3)"),
            })),
          )
          .slice(-14)
          .reverse()
      : (data.activity ?? [])
          .filter((e) => e.kind !== "thinking")
          .slice(-14)
          .reverse()
          .map((e, i) => {
            const s = sessions.find((x) => x.id === e.sessionId)
            const tool = e.kind === "tool" || e.kind === "tool-failed"
            return {
              key: `${e.sessionId}${e.at}${i}`,
              at: e.at,
              verb: tool ? verb(e.detail) : e.kind,
              detail: `${s?.title ?? ""}${tool && e.summary ? ` · ${e.summary}` : ""}`,
              color: e.kind === "tool-failed" ? "var(--z-err)" : (s?.engineColor ?? "var(--z-ink3)"),
            }
          })

  return (
    <>
      <div className="zen-rpanel">
        <div className="zen-garden">
          <Garden sessions={shown} rest={rest} activity={data.activity ?? []} onHover={setHovered} />
          <div className="zen-gcap">
            <span className="zen-gcap-title">{w.garden}</span>
            <span className="zen-gcap-stat">
              {running} {w.breathing} · {waiting} {w.waitingN}
            </span>
          </div>
          <div className="zen-glegend">
            <span>
              {hovered
                ? `${hovered.title} · ${statusWord(w, zenStatus(hovered.statusKind, hovered.pr?.state))}`
                : w.clickStone}
            </span>
            <span className="zen-ghint">
              {sessions.length} {w.sessions}
            </span>
          </div>
        </div>
        {cells.length > 0 && (
          <div className="zen-metrics" style={{ gridTemplateColumns: `repeat(${cells.length}, 1fr)` }}>
            {cells}
          </div>
        )}
        {total > 0 && (
          <div className="zen-ratio">
            <i style={{ width: `${(add / total) * 100}%`, background: "var(--z-ok)" }} />
            <i style={{ width: `${(rem / total) * 100}%`, background: "var(--z-err)" }} />
          </div>
        )}
        <div className="zen-trace-head">
          <span className="zen-trace-title">{w.trace}</span>
          <div className="zen-scope">
            <button type="button" aria-pressed={scope === "session"} onClick={() => setScope("session")}>
              {w.current}
            </button>
            <button type="button" aria-pressed={scope === "global"} onClick={() => setScope("global")}>
              {w.global}
            </button>
          </div>
        </div>
        <div className="zen-trace">
          {traces.length === 0 && <div className="zen-quiet">{w.noTrace}</div>}
          {traces.map((t) => (
            <div key={t.key} className="zen-titem">
              <span className="zen-ttime">{hm(t.at)}</span>
              <span className="zen-taxis">
                <span className="zen-tnode" style={{ background: t.color }} />
              </span>
              <div className="zen-tbody" title={t.detail}>
                <span className="zen-tverb">{t.verb}</span>
                <span className="zen-tdetail">{t.detail}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <footer className="zen-root zen-foot zen-rfoot">
        <span>
          {data.repo ?? ""}
          {data.branch ? ` · ${data.branch}` : ""}
        </span>
        <span>
          {data.pr ? `PR #${data.pr.number} · ${data.pr.state}` : ""}
          {!data.pr && data.context?.percent != null ? `${w.ctx} ${Math.round(data.context.percent)}%` : ""}
        </span>
      </footer>
    </>
  )
}
