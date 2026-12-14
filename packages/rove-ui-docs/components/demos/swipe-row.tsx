import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

export default function SwipeRowDemo() {
  return (
    <div className="w-full max-w-sm">
      <SwipeRow right={{ label: "Delete", tone: "danger", run: () => {} }}>
        <div className="px-3 py-2.5">Fix the flaky login test</div>
      </SwipeRow>
    </div>
  )
}
