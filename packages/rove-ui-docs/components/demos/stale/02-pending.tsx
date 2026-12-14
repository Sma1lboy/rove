import { Pending } from "@sma1lboy/rove-ui/stale.tsx"

export default function StalePending() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <Pending rows={2} />
      <Pending rows={3} row="h-9" label="Loading sessions" />
    </div>
  )
}
