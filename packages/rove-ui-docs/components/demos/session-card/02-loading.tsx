import { SessionCardSkeleton } from "@sma1lboy/rove-ui/ai/session-card.tsx"

export default function SessionCardLoading() {
  return (
    <div className="grid w-full max-w-2xl grid-cols-2 gap-3 rounded-panel bg-canvas p-4 w-narrow:grid-cols-1">
      <SessionCardSkeleton />
      <SessionCardSkeleton />
    </div>
  )
}
