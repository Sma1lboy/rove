import React from "react"
import { Css, words } from "./shared.tsx"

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
    readonly engineFamily?: string
    readonly narrow: boolean
    readonly usage?: readonly Reading[]
    readonly files?: readonly unknown[]
  }
}

const pctOf = (r: Reading) => Math.max(0, Math.min(100, Math.round(r.pct ?? 0)))
/** A reading's pigment: its engine's tint, red when the window is nearly spent. */
const ink = (r: Reading) => (r.tone === "crit" ? "var(--z-err)" : (r.engineColor ?? "var(--z-ink2)"))

/** The engine, the files changed against the base, and this engine's quota: its fullest window as a bar, hover for the rest. */
export default function SessionFooter({ data, locale }: Props) {
  const w = words(locale)
  // `usage` covers every engine signed in: this footer is one session's, so only its engine's readings belong.
  const readings = (data.usage ?? []).filter(
    (r) =>
      r.pct !== null && r.engineId !== undefined && (r.engineId === data.engineId || r.engineId === data.engineFamily),
  )
  const fullest = [...readings].sort((a, b) => pctOf(b) - pctOf(a))[0]
  const files = data.files?.length ?? 0
  return (
    <footer className={`zen-root zen-foot zen-tfoot${data.narrow ? " zen-narrow" : ""}`}>
      <Css />
      <div className="zen-foot-left">
        <span style={{ color: "var(--z-ink2)" }}>{data.engineName ?? "—"}</span>
        {files > 0 && (
          <>
            <span className="zen-dim zen-foot-wait">·</span>
            <span className="zen-foot-wait">
              {files} {w.filesChanged}
            </span>
          </>
        )}
      </div>
      {fullest && (
        <div
          className="zen-quotas"
          title={readings.map((r) => `${r.label}${r.window ? ` ${r.window}` : ""} ${pctOf(r)}%`).join("\n")}
        >
          <span className="zen-q">
            <span className="zen-qname">
              {w.usage}
              {fullest.window ? ` · ${fullest.window}` : ""}
            </span>
            <span className="zen-qtrack">
              <span className="zen-qfill" style={{ width: `${pctOf(fullest)}%`, background: ink(fullest) }} />
            </span>
            <span>{pctOf(fullest)}%</span>
          </span>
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
