import { type Mode, Style, hhmm, root, words } from "./shared.tsx"

export interface Reading {
  readonly label: string
  readonly pct: number | null
  readonly tone: "ok" | "warn" | "crit"
  readonly detail?: string
  readonly engineId?: string
  readonly window?: string
  readonly resetsAt?: number
  readonly engineColor?: string
}
interface Props {
  readonly data: {
    readonly usage: readonly Reading[]
    readonly settingsLabel: string
    readonly unreadCount: number
    readonly onOpenSettings: () => void
    readonly onOpenInbox: () => void
  }
  readonly mode: Mode
  readonly locale: string
}

const TONE: Record<string, string> = { warn: "var(--sw-wait)", crit: "var(--sw-err)" }

/** The power board: one bar per engine quota window, in the engine's colour, with the window and percent. */
export default function RailFoot({ data, mode, locale }: Props) {
  const t = words(locale)
  return (
    <div {...root(mode, "sw-rfoot")}>
      <Style />
      <PowerBars usage={data.usage} resets={t.resets} />
      <div className="sw-rlinks">
        <button type="button" className="sw-rlink" onClick={data.onOpenInbox}>
          {t.inbox}
          {data.unreadCount > 0 ? ` ${data.unreadCount}` : ""}
        </button>
        <button type="button" className="sw-rlink" onClick={data.onOpenSettings}>
          ⚙ {data.settingsLabel || t.settings}
        </button>
      </div>
    </div>
  )
}

/** One bar per engine quota window, in the engine's colour, with the window and percent. */
export function PowerBars({ usage, resets }: { usage: readonly Reading[]; resets: string }) {
  return (
    <>
      {usage.map((u) => {
        const c = TONE[u.tone] ?? u.engineColor ?? "var(--sw-ink2)"
        const reset = u.resetsAt ? ` · ${resets} ${hhmm(u.resetsAt)}` : ""
        return (
          <div className="sw-power" key={`${u.label}:${u.window ?? ""}`} title={`${u.detail ?? u.label}${reset}`}>
            <span style={{ color: u.engineColor ?? "var(--sw-ink2)" }}>● {u.label}</span>
            <div className="sw-pbar">
              <i style={{ width: `${Math.max(0, Math.min(100, u.pct ?? 0))}%`, background: c }} />
            </div>
            <span>
              {u.window ?? ""} {u.pct === null ? "—" : `${Math.round(u.pct)}%`}
            </span>
          </div>
        )
      })}
    </>
  )
}
