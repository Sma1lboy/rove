import type React from "react"
import { Css } from "./zen.tsx"

interface PanelTitleProps {
  readonly data: {
    readonly title: string
    readonly hint: string
    readonly kind: string
    readonly expanded: boolean
    readonly onToggleExpand?: () => void
    readonly onClose: () => void
  }
  readonly defaultNode: React.ReactNode
}

/** The panel's name underlined, the rest of the row a hairline. The browser keeps its own tab strip. */
export default function PanelTitle({ data, defaultNode }: PanelTitleProps) {
  if (data.kind === "browser") return defaultNode
  return (
    <div className="zen-tabs">
      <Css />
      <span className="zen-tab" title={data.hint}>
        {data.title}
      </span>
      <span className="zen-rule" />
      {data.onToggleExpand && (
        <button type="button" aria-label={data.expanded ? "Restore" : "Expand"} onClick={data.onToggleExpand}>
          {data.expanded ? "↙" : "↗"}
        </button>
      )}
      <button type="button" aria-label="Close" onClick={data.onClose}>
        ×
      </button>
    </div>
  )
}
