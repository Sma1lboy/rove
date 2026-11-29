import type React from "react"
import { useState } from "react"
import { Feed, toolsOf } from "./Feed.tsx"
import type { ReceiptData } from "./Receipt.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface PanelProps {
  readonly data: ReceiptData & {
    readonly views: readonly { readonly kind: string; readonly title: string; readonly open: boolean }[]
    readonly activeView?: string
    readonly onShowView: (kind: string) => void
  }
  readonly defaultNode: React.ReactNode
  readonly locale: string
}

const ROVE_TABS = ["diff", "files", "quota"]
/** The mockup labels Rove's views twice in Chinese: its own word, then the English one. */
const EN_LABEL: Record<string, string> = { diff: "Diff", files: "Files", quota: "Context" }

/** The right column: the thermal feed first, then Rove's own Diff / Files / Context views. */
export default function Panel({ data, defaultNode, locale }: PanelProps) {
  const w = words(locale)
  const [tab, setTab] = useState<string>("feed")
  const count = toolsOf(data).length
  const views = ROVE_TABS.map((k) => data.views.find((v) => v.kind === k)).filter((v) => v !== undefined)
  const show = (kind: string) => {
    setTab(kind)
    if (kind !== "feed") data.onShowView(kind)
  }
  return (
    <div className="rc-root rc-panel">
      <Css />
      <div className="rc-tabs" role="tablist">
        <button type="button" role="tab" className="rc-tab" aria-selected={tab === "feed"} onClick={() => show("feed")}>
          {w("feed")} <em className="rc-tnum">{count}</em>
        </button>
        {views.map((v) => (
          <button
            type="button"
            role="tab"
            key={v.kind}
            className="rc-tab"
            aria-selected={tab === v.kind}
            onClick={() => show(v.kind)}
          >
            {locale === "en" ? v.title : `${v.title} ${EN_LABEL[v.kind] ?? ""}`}
          </button>
        ))}
      </div>
      {tab === "feed" ? <Feed data={data} locale={locale} /> : <div className="rc-view">{defaultNode}</div>}
    </div>
  )
}
