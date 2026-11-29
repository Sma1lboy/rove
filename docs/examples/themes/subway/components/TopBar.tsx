import {
  type Activity,
  GROUPS,
  GROUP_SIG,
  type Mode,
  type Session,
  Style,
  clip,
  lineCodes,
  pad2,
  root,
  toolName,
  useNow,
  words,
} from "./shared.tsx"

interface Props {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly taskCount: number
    readonly railFolded: boolean
    readonly onToggleRail: () => void
    readonly mode: Mode
    readonly onSetMode: (mode: Mode) => void
    readonly onOpenSettings: () => void
    readonly sessions?: readonly Session[]
    readonly activity?: readonly Activity[]
  }
  readonly mode: Mode
  readonly locale: string
}

const RIBBON = ["#cc785c", "#9b87f5", "#61aaf2", "#52c985", "#f0b849"]

/** The control-room bar: roundel, signal chips that filter the lines, the LED of the latest real event, mode and clock. */
export default function TopBar({ data, mode, locale }: Props) {
  const t = words(locale)
  const now = useNow(1000)
  const d = new Date(now)
  const codes = lineCodes(data.sessions)
  const last = data.activity?.length ? data.activity[data.activity.length - 1] : undefined
  const lastSession = last ? data.sessions?.find((s) => s.id === last.sessionId) : undefined
  const running = data.counts.working ?? 0
  const led = last
    ? `▶ ${codes.get(last.sessionId) ?? ""} ${clip(lastSession?.title ?? "", 28)} · ${[last.kind.startsWith("tool") ? toolName(last.detail) : last.detail || last.kind, last.summary && clip(last.summary, 60)].filter(Boolean).join(" ")} · ${t.ledRunning(running)}`
    : running > 0
      ? `▶ ${t.ledRunning(running)}`
      : t.ledIdle
  return (
    <div {...root(mode, "sw-top")}>
      <Style />
      <div className="sw-ribbon" aria-hidden="true">
        {RIBBON.map((c) => (
          <i key={c} style={{ background: c }} />
        ))}
      </div>
      <header className="sw-bar">
        <button type="button" className="sw-brand" title={t.fold} onClick={data.onToggleRail}>
          <span className="sw-roundel" aria-hidden="true" />
          <span className="sw-brand-text">
            <span className="sw-brand-name">ROVE METRO</span>
            <span className="sw-brand-sub">{t.brandSub}</span>
          </span>
        </button>
        <div className="sw-sigs">
          {GROUPS.map((g) => (
            <button
              type="button"
              key={g}
              className={`sw-sig ${data.filter === g ? "on" : ""}`}
              aria-pressed={data.filter === g}
              onClick={() => data.onFilter(data.filter === g ? null : g)}
            >
              <span className={`sw-dot ${GROUP_SIG[g]}`} />
              {data.counts[g] ?? 0} {t.group[g]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="sw-led"
          title={led}
          onClick={() => lastSession?.onSelect()}
          disabled={!lastSession}
          style={{ font: "inherit" }}
        >
          <span className="sw-led-tag">{t.live}</span>
          <span className="sw-led-text">{led}</span>
        </button>
        <div className="sw-acts">
          <button
            type="button"
            className={`sw-btn ${mode === "dark" ? "on" : ""}`}
            title={t.modeTitle}
            onClick={() => data.onSetMode(mode === "dark" ? "light" : "dark")}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="3" />
              <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
            </svg>
            <span>{mode === "dark" ? t.modeDark : t.modeLight}</span>
          </button>
          <button type="button" className="sw-btn" title={t.settings} onClick={data.onOpenSettings}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="8" cy="8" r="2.3" />
              <path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6L11 5M5 11l-1.4 1.4" />
            </svg>
          </button>
          <div className="sw-clock">
            {pad2(d.getHours())}:{pad2(d.getMinutes())}:{pad2(d.getSeconds())}
          </div>
        </div>
      </header>
    </div>
  )
}
