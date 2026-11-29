import { type Mode, Style, root, words } from "./shared.tsx"

interface Props {
  readonly data: {
    readonly pane: "list" | "session" | "page"
    readonly onShowList: () => void
    readonly views: readonly { readonly kind: string; readonly title: string }[]
    readonly view: string
    readonly onShowView: (kind: string) => void
    readonly packageView: string | null
  }
  readonly mode: Mode
  readonly locale: string
}

/** Over an open line or page: the way back to the lines, and Rove's other views of the session. */
export default function PhoneHead({ data, mode, locale }: Props) {
  const t = words(locale)
  const others = data.views.filter((v) => v.kind !== "terminal")
  const current = data.packageView === null && others.some((v) => v.kind === data.view) ? data.view : ""
  return (
    <div {...root(mode, "sw-phhead")}>
      <Style />
      <button type="button" className="sw-phback" onClick={data.onShowList}>
        {t.phBack}
      </button>
      <span className="sw-phtitle" />
      {data.pane === "session" && others.length > 0 && (
        <select
          className="sw-phmore"
          aria-label={t.phMore}
          value={current}
          onChange={(e) => e.target.value && data.onShowView(e.target.value)}
        >
          <option value="">{t.phMore}</option>
          {others.map((v) => (
            <option key={v.kind} value={v.kind}>
              {v.title}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
