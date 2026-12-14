import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function CardHeadBadge() {
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card p-3">
      <CardHead
        name="GitHub"
        badge={<Chip tone="success">connected</Chip>}
        note="Clone, push and open pull requests from any session."
      />
    </div>
  )
}
