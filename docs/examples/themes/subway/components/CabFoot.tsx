import { type Ctx, type Mode, Style, glyph, kfmt, root } from "./shared.tsx"

interface Props {
  readonly data: {
    readonly engineName?: string
    readonly engineColor?: string
    readonly engineFamily?: string
    readonly model?: string
    readonly statusKind: string
    readonly narrow: boolean
    readonly tabs: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
    readonly onSelectTab: (id: string) => void
    readonly context?: Ctx | null
  }
  readonly mode: Mode
}

/** The consist: the model as the locomotive, the session's tabs as its cars, and the context window it carries. */
export default function CabFoot({ data, mode }: Props) {
  const eng = data.engineColor ?? "var(--sw-idle)"
  const ctx = data.context
  return (
    <div {...root(mode, "sw-cabfoot")} style={{ contain: "inline-size", overflow: "hidden", minWidth: 0 }}>
      <Style />
      {(data.model || data.engineName) && (
        <span className="sw-car" style={{ color: eng, borderColor: `color-mix(in srgb, ${eng} 35%, transparent)` }}>
          {glyph(data.engineFamily)} {data.model || data.engineName}
        </span>
      )}
      {data.tabs.length > 1 &&
        data.tabs.map((tab, i) => (
          <button
            type="button"
            key={tab.id}
            className={`sw-car ${tab.active ? "on" : ""}`}
            aria-pressed={tab.active}
            onClick={() => data.onSelectTab(tab.id)}
          >
            <i style={{ background: tab.active ? "var(--sw-run)" : "var(--sw-ink3)" }} />
            {i + 1} {tab.label}
          </button>
        ))}
      {ctx && (
        <span className="sw-car" style={{ marginLeft: "auto" }}>
          CTX <b style={{ color: "var(--sw-ink)" }}>{kfmt(ctx.used)}</b>
          {ctx.percent !== null ? ` · ${Math.round(ctx.percent)}%` : ""}
        </span>
      )}
    </div>
  )
}
