import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

export default function SwipeRowDemo() {
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
      <SwipeRow peek={132} right={{ label: "Archive", tone: "danger", run: () => {} }}>
        <div className="flex min-h-13 items-center px-4 font-medium">Fix the flaky login test</div>
      </SwipeRow>
    </div>
  )
}
