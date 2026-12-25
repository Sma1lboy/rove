import { SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"

const ARCHIVE = { label: "Archive", tone: "neutral", run: () => {} } as const

export default function SwipeRowGround() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="overflow-hidden rounded-panel border-hairline border-border/60 bg-panel">
        <SwipeRow ground="surface" peek={132} right={ARCHIVE}>
          <div className="flex min-h-13 items-center px-4 font-medium">A row on a card</div>
        </SwipeRow>
      </div>
      <SwipeRow ground="paper" peek={132} right={ARCHIVE}>
        <div className="flex min-h-13 items-center px-4 font-medium">A row straight on the page</div>
      </SwipeRow>
      <span className="px-4 text-meta text-muted-foreground">
        The ground is the colour a row takes while it is slid aside, so pick the one it sits on.
      </span>
    </div>
  )
}
