import React from "react"
import { Css, statusWord, words, zenStatus } from "./shared.tsx"

interface Reading {
  readonly label: string
  readonly pct: number | null
  readonly tone: "ok" | "warn" | "crit"
  readonly detail?: string
  readonly engineId?: string
  readonly window?: string
  readonly engineColor?: string
}
interface Props {
  readonly locale?: string
  readonly data: {
    readonly engineId?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly model?: string
    readonly statusKind: string
    readonly narrow: boolean
    readonly usage?: readonly Reading[]
    readonly files?: readonly unknown[]
  }
}

const pctOf = (r: Reading) => Math.max(0, Math.min(100, Math.round(r.pct ?? 0)))
/** A reading's pigment: its engine's tint, red when the window is nearly spent. */
const ink = (r: Reading) => (r.tone === "crit" ? "var(--z-err)" : (r.engineColor ?? "var(--z-ink2)"))

/** Engine and model, the state and the changed files, then a hair-thin bar per engine's quota; hover for all windows. */
export default function SessionFooter({ data, locale }: Props) {
  const w = words(locale)
  const readings = (data.usage ?? []).filter((r) => r.pct !== null)
  const perEngine = new Map<string, Reading>()
  for (const r of readings) if (!perEngine.has(r.engineId ?? r.label)) perEngine.set(r.engineId ?? r.label, r)
  const files = data.files?.length ?? 0
  return (
    <footer className={`zen-root zen-foot zen-tfoot${data.narrow ? " zen-narrow" : ""}`}>
      <Css />
      <div className="zen-foot-left">
        <span style={{ color: "var(--z-ink2)" }}>
          {data.engineName ?? "—"}
          {data.model ? ` · ${data.model}` : ""}
        </span>
        <span className="zen-dim zen-foot-wait">·</span>
        <span className="zen-foot-wait">
          {statusWord(w, zenStatus(data.statusKind))}
          {files > 0 ? ` · ${files} ${w.filesWaiting}` : ""}
        </span>
      </div>
      {perEngine.size > 0 && (
        <div
          className="zen-quotas"
          title={readings.map((r) => `${r.label}${r.window ? ` ${r.window}` : ""} ${pctOf(r)}%`).join("\n")}
        >
          {[...perEngine.values()].map((r) => (
            <span key={r.engineId ?? r.label} className="zen-q">
              <span className="zen-qname">{r.label.split(" ")[0]}</span>
              <span className="zen-qtrack">
                <span className="zen-qfill" style={{ width: `${pctOf(r)}%`, background: ink(r) }} />
              </span>
              <span>{pctOf(r)}%</span>
            </span>
          ))}
          <div className="zen-qpop" role="tooltip">
            <div className="zen-qp-head">
              <span>{w.usage}</span>
            </div>
            {readings.map((r) => (
              <div key={`${r.engineId ?? r.label}${r.window ?? ""}${r.label}`} className="zen-qp-row" title={r.detail}>
                <span>
                  {r.label}
                  {r.window ? ` ${r.window}` : ""}
                </span>
                <span className="zen-qp-bar">
                  <i style={{ width: `${pctOf(r)}%`, background: ink(r) }} />
                </span>
                <span>{pctOf(r)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </footer>
  )
}
