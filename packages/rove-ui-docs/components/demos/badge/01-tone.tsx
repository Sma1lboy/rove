import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"

const TONES = ["muted", "primary", "info", "success", "warning", "danger"] as const

export default function BadgeToneDemo() {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-2">
        {TONES.map((tone) => (
          <Badge key={tone} tone={tone} dot>
            {tone}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {TONES.map((tone) => (
          <Badge key={tone} tone={tone} solid>
            {tone}
          </Badge>
        ))}
      </div>
      <div className="flex w-44 justify-center">
        <Badge tone="info" dot tip="Waiting for a reviewer to approve the migration">
          <span>Waiting for a reviewer to approve the migration</span>
        </Badge>
      </div>
    </div>
  )
}
