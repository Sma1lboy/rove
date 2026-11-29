import React from "react"
import { Css, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly settingsLabel: string
    readonly onOpenSettings: () => void
    readonly sessions?: readonly { engineId?: string; engineName?: string; engineColor?: string }[]
  }
}

/** Sessions per engine, each with its pigment, and the way to Settings. */
export default function RailFooter({ data, locale }: Props) {
  const w = words(locale)
  const tally = new Map<string, { name: string; color?: string; n: number }>()
  for (const s of data.sessions ?? []) {
    const key = s.engineId ?? "?"
    const t = tally.get(key) ?? { name: s.engineName ?? key, color: s.engineColor, n: 0 }
    t.n += 1
    tally.set(key, t)
  }
  return (
    <footer className="zen-root zen-foot zen-rail-foot">
      <Css />
      <div className="zen-tally">
        {[...tally.values()]
          .sort((a, b) => b.n - a.n)
          .map((t) => (
            <span key={t.name}>
              <i style={{ background: t.color ?? "var(--z-ink3)" }} />
              {t.name} <b>{t.n}</b>
            </span>
          ))}
      </div>
      <button type="button" className="zen-foot-link" onClick={data.onOpenSettings}>
        {data.settingsLabel || w.settings}
      </button>
    </footer>
  )
}
