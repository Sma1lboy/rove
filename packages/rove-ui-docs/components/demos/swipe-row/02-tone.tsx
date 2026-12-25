import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

const ROWS = [
  { tone: "accent", label: "Pin", title: "Refund rounding" },
  { tone: "danger", label: "Delete", title: "Old release script" },
  { tone: "neutral", label: "Archive", title: "Docs link check" },
] as const

export default function SwipeRowTone() {
  return (
    <div className="flex w-full max-w-sm flex-col divide-y-(--hairline) divide-border overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
      {ROWS.map(({ tone, label, title }) => (
        <SwipeRow key={tone} peek={132} right={{ label, tone, run: () => {} }}>
          <div className="flex min-h-13 items-center justify-between px-4">
            <span className="font-medium">{title}</span>
            <span className="text-meta text-muted-foreground">{tone}</span>
          </div>
        </SwipeRow>
      ))}
    </div>
  )
}
