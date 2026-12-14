import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

export default function SwipeRowGround() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SwipeRow ground="surface" right={{ label: "Archive", tone: "neutral", run: () => {} }}>
        <div className="px-3 py-2.5">Surface ground</div>
      </SwipeRow>
      <SwipeRow ground="paper" right={{ label: "Archive", tone: "neutral", run: () => {} }}>
        <div className="px-3 py-2.5">Paper ground</div>
      </SwipeRow>
    </div>
  )
}
