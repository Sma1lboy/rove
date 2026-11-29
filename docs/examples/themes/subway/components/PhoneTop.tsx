import { type Activity, type Mode, type Session, Style, ledText, pad2, root, useNow, words } from "./shared.tsx"

/** The package's own tab: the selected line's map, drawn by `session.body`. */
export const MAP_VIEW = "map"

interface Props {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly selectedId?: string
    readonly mode: Mode
    readonly onSetMode: (mode: Mode) => void
    readonly onOpenSettings: () => void
    readonly pane: "list" | "session" | "page"
    readonly onShowList: () => void
    readonly onShowView: (kind: string) => void
    readonly packageView: string | null
    readonly onPackageView: (view: string | null) => void
    readonly sessions?: readonly Session[]
    readonly activity?: readonly Activity[]
  }
  readonly mode: Mode
  readonly locale: string
}

const RIBBON = ["#cc785c", "#9b87f5", "#61aaf2", "#52c985", "#f0b849"]

/** The phone's control-room bar: roundel, mode, settings and clock; the LED of the latest event; the pane switcher. */
export default function PhoneTop({ data, mode, locale }: Props) {
  const t = words(locale)
  const d = new Date(useNow(1000))
  const { text: led, session } = ledText(t, data.sessions, data.activity, data.counts.working ?? 0)
  const on =
    data.pane === "list"
      ? "list"
      : data.pane === "session" && data.packageView === MAP_VIEW
        ? "map"
        : data.pane === "session"
          ? "cab"
          : ""
  const none = !data.selectedId
  const tab = (id: string, label: string, sig: string, go: () => void, disabled = false) => (
    <button
      type="button"
      data-ph-tab={id}
      className={`sw-sig ${on === id ? "on" : ""}`}
      aria-pressed={on === id}
      disabled={disabled}
      title={disabled ? t.phPick : undefined}
      onClick={go}
    >
      <span className={`sw-dot ${sig}`} />
      {label}
    </button>
  )
  return (
    <div {...root(mode, "sw-phtop")}>
      <Style />
      <div className="sw-ribbon" aria-hidden="true">
        {RIBBON.map((c) => (
          <i key={c} style={{ background: c }} />
        ))}
      </div>
      <div className="sw-phbar">
        <div className="sw-brand">
          <span className="sw-roundel" aria-hidden="true" />
          <span className="sw-brand-text">
            <span className="sw-brand-name">ROVE METRO</span>
            <span className="sw-brand-sub">{t.brandSub}</span>
          </span>
        </div>
        <button
          type="button"
          className={`sw-btn ${mode === "dark" ? "on" : ""}`}
          title={t.modeTitle}
          aria-label={mode === "dark" ? t.modeDark : t.modeLight}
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
        </button>
        <button
          type="button"
          className="sw-btn"
          title={t.settings}
          aria-label={t.settings}
          onClick={data.onOpenSettings}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="8" cy="8" r="2.3" />
            <path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6L11 5M5 11l-1.4 1.4" />
          </svg>
        </button>
        <div className="sw-clock">
          {pad2(d.getHours())}:{pad2(d.getMinutes())}
        </div>
      </div>
      <button type="button" className="sw-led" title={led} onClick={() => session?.onSelect()} disabled={!session}>
        <span className="sw-led-tag">{t.live}</span>
        <span className="sw-led-text">{led}</span>
      </button>
      <nav className="sw-switch">
        {tab("list", t.phLines, "idle", data.onShowList)}
        {tab("cab", t.phCab, "run", () => data.onShowView("terminal"), none)}
        {tab("map", t.phMap, "merged", () => data.onPackageView(MAP_VIEW), none)}
      </nav>
    </div>
  )
}
