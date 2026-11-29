import type React from "react"
import { FEED_VIEW, clock, fmtK } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface FooterProps {
  readonly data: {
    readonly taskId: string
    readonly branch?: string
    readonly repo?: string
    readonly engineId?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly model?: string
    readonly narrow: boolean
    readonly packageView?: string | null
    readonly view?: string
    readonly usage?: readonly {
      readonly label: string
      readonly pct: number | null
      readonly tone: "ok" | "warn" | "crit"
      readonly detail?: string
      readonly engineId?: string
    }[]
    readonly context?: { readonly percent: number | null; readonly used: number; readonly window: number | null } | null
    readonly activity?: readonly {
      readonly sessionId: string
      readonly kind: string
      readonly at: number
      readonly detail: string
    }[]
  }
  readonly locale: string
}

/** Subagents this session started, from its lifecycle events: each start is running until a stop answers it. */
function subagents(events: FooterProps["data"]["activity"], taskId: string) {
  const runs: { at: number; name: string; working: boolean }[] = []
  for (const e of events ?? []) {
    if (e.sessionId !== taskId) continue
    if (e.kind === "subagent-start") runs.push({ at: e.at, name: e.detail, working: true })
    else if (e.kind === "subagent-stop") {
      const open = runs.find((r) => r.working)
      if (open) open.working = false
    }
  }
  return runs.slice(-3)
}

/** Under the centre: the engine's quota meters and context, then this session's subagents and where it runs. */
export default function SessionFooter({ data, locale }: FooterProps) {
  const w = words(locale)
  const model = (data.model ?? "").replace(new RegExp(`^${data.engineId ?? "-"}-`, "i"), "")
  // This engine's windows first; another engine's carry its name so they are not read as this one's.
  const usage = (data.usage ?? []).filter((u) => u.pct !== null)
  const meters = [
    ...usage.filter((u) => u.engineId === data.engineId).map((u) => ({ ...u, name: u.detail || u.label })),
    ...usage.filter((u) => u.engineId !== data.engineId).map((u) => ({ ...u, name: `${u.label} ${u.detail ?? ""}` })),
  ].slice(0, 3)
  const ctx = data.context
  const subs = subagents(data.activity, data.taskId)
  // On a phone the strip belongs to the terminal pane, as in the mockup: not under the feed or Rove's views.
  if (data.narrow && (data.packageView === FEED_VIEW || (data.view ?? "terminal") !== "terminal")) return null
  return (
    <div
      className="rc-root rc-foot"
      style={{ "--rc-eng-cur": data.engineColor ?? "var(--accent)" } as React.CSSProperties}
    >
      <Css />
      <div className="rc-quota rc-tnum">
        <span className="who">{[data.engineName, model].filter(Boolean).join(" · ")}</span>
        {meters.map((m) => (
          <span className="rc-meter" key={`${m.label}:${m.detail}`}>
            {m.name}
            <span className="rc-bar">
              <i className={m.tone === "ok" ? "" : m.tone} style={{ width: `${Math.min(100, m.pct ?? 0)}%` }} />
            </span>
            <b>{Math.round(m.pct ?? 0)}%</b>
          </span>
        ))}
        {ctx && (
          <span>
            {w("ctx")} {fmtK(ctx.used)}
            {ctx.window ? `/${fmtK(ctx.window)}` : ""}
          </span>
        )}
      </div>
      {!data.narrow && (
        <div className="rc-subs rc-tnum">
          {subs.map((s) => (
            <span className={`rc-subchip ${s.working ? "working" : ""}`} key={s.at}>
              <i />
              <b>{s.name || "subagent"}</b>
              <span>{clock(s.at).slice(0, 5)}</span>
            </span>
          ))}
          {(data.branch || data.repo) && (
            <span className="end">
              {data.repo ?? ""}
              {data.branch ? ` · ${data.branch}` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
