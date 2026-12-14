import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

export default function SwipeRowTone() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SwipeRow right={{ label: "Pin", tone: "accent", run: () => {} }}>
        <div className="px-3 py-2.5">Accent: refund rounding</div>
      </SwipeRow>
      <SwipeRow right={{ label: "Delete", tone: "danger", run: () => {} }}>
        <div className="px-3 py-2.5">Danger: stale worktree</div>
      </SwipeRow>
      <SwipeRow right={{ label: "Archive", tone: "neutral", run: () => {} }}>
        <div className="px-3 py-2.5">Neutral: docs link check</div>
      </SwipeRow>
    </div>
  )
}
