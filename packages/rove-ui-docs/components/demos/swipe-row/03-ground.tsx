import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

export default function SwipeRowGround() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
        <SwipeRow ground="surface" right={{ label: "Archive", tone: "neutral", run: () => {} }}>
          <div className="flex min-h-13 items-center px-4 font-medium">A row on a card</div>
        </SwipeRow>
      </div>
      <SwipeRow ground="paper" right={{ label: "Archive", tone: "neutral", run: () => {} }}>
        <div className="flex min-h-13 items-center px-4 font-medium">A row straight on the page</div>
      </SwipeRow>
    </div>
  )
}
