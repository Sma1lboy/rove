import { type Mode, type Session, Style, commonBase, root, short, signal, words, zones } from "./shared.tsx"

interface Props {
  readonly data: {
    readonly kind: "project" | "state"
    readonly label: string
    readonly repo?: string
    readonly count: number
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
    readonly sessions?: readonly Session[]
  }
  readonly mode: Mode
  readonly locale: string
}

/** A workspace as a fare zone: its letter, name, the base its lines leave from and how many are running. */
export default function ZoneHeader({ data, mode, locale }: Props) {
  const t = words(locale)
  const name = data.repo?.split("/").pop() ?? data.label
  const all = zones(data.sessions)
  const at = data.kind === "project" ? all.indexOf(name) : -1
  const mine = (data.sessions ?? []).filter((s) => (s.repo ?? "") === name)
  const base = commonBase(mine)
  const running = mine.filter((s) => signal(s.statusKind) === "run").length
  return (
    <div {...root(mode)}>
      <Style />
      <div className="sw-zone" style={{ paddingRight: 10 }}>
        <button
          type="button"
          className="sw-zone"
          style={{ padding: 0, flex: 1, minWidth: 0 }}
          aria-expanded={!data.collapsed}
          onClick={data.onToggle}
        >
          <span className="sw-zfold" aria-hidden="true">
            {data.collapsed ? "▸" : "▾"}
          </span>
          {at >= 0 && <span className="sw-zcode">ZONE {String.fromCharCode(65 + (at % 26))}</span>}
          <span className="sw-zname">{data.label}</span>
          <span className="sw-ztrunk">
            {[base && short(base), t.linesCount(data.count), running > 0 && `${running}▶`].filter(Boolean).join(" · ")}
          </span>
        </button>
        {data.onNewTask && (
          <button type="button" className="sw-zadd" title={t.newHere} aria-label={t.newHere} onClick={data.onNewTask}>
            +
          </button>
        )}
      </div>
    </div>
  )
}
