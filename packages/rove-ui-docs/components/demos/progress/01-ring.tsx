import { ProgressRing } from "@sma1lboy/rove-ui/display/progress.tsx"

export default function ProgressRingDemo() {
  return (
    <div className="flex items-center gap-5">
      <ProgressRing label="Context used" value={18} size={20} stroke={3} />
      <ProgressRing label="Context used" value={46} size={40}>
        46
      </ProgressRing>
      <ProgressRing label="Context used" value={82} size={56} stroke={5} tone="warning">
        82%
      </ProgressRing>
      <ProgressRing label="Context used" value={100} size={56} stroke={5} tone="danger">
        Full
      </ProgressRing>
    </div>
  )
}
