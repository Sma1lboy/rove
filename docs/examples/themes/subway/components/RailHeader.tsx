import { GROUPS, type Mode, Style, root, words } from "./shared.tsx"

interface Props {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly taskCount: number
    readonly unreadCount: number
    readonly onNewSession: () => void
    readonly onOpenInbox: () => void
    readonly pages: readonly {
      readonly id: string
      readonly label: string
      readonly active: boolean
      readonly onOpen: () => void
    }[]
  }
  readonly mode: Mode
  readonly locale: string
}

/** "LINES" with the count and Rove's page links, the dashed new-line ticket, and the status filter tabs. */
export default function RailHeader({ data, mode, locale }: Props) {
  const t = words(locale)
  return (
    <div {...root(mode)}>
      <Style />
      <div className="sw-rhead">
        <span className="sw-rtitle">{t.lines}</span>
        <nav className="sw-pages">
          <button type="button" className="sw-page" onClick={data.onOpenInbox}>
            {t.inbox}
            {data.unreadCount > 0 ? ` ${data.unreadCount}` : ""}
          </button>
          {data.pages.map((p) => (
            <button type="button" key={p.id} className={`sw-page ${p.active ? "on" : ""}`} onClick={p.onOpen}>
              {p.label}
            </button>
          ))}
        </nav>
        <span className="sw-rcount">{t.linesCount(data.taskCount)}</span>
      </div>
      <button type="button" className="sw-newline" onClick={data.onNewSession}>
        {t.newLine}
      </button>
      <div className="sw-filters" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={data.filter === null}
          className={`sw-fchip ${data.filter === null ? "on" : ""}`}
          onClick={() => data.onFilter(null)}
        >
          {t.all}
        </button>
        {GROUPS.map((g) => (
          <button
            type="button"
            role="tab"
            key={g}
            aria-selected={data.filter === g}
            className={`sw-fchip ${data.filter === g ? "on" : ""}`}
            onClick={() => data.onFilter(data.filter === g ? null : g)}
          >
            {t.chip[g]}
            <b>{data.counts[g] ?? 0}</b>
          </button>
        ))}
      </div>
    </div>
  )
}
