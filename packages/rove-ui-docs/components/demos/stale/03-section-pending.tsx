import { SectionPending } from "@sma1lboy/rove-ui/stale.tsx"

export default function StaleSectionPending() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4">
      <SectionPending failed={false} rows={2} onRetry={() => {}} />
      <SectionPending failed error="daemon is not running" onRetry={() => {}} />
    </div>
  )
}
