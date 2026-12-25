import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"

export default function CardHeadBadge() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel p-edge-5">
      <CardHead
        name="GitHub"
        badge={<Chip tone="success">connected</Chip>}
        note="Clone, push and open pull requests from any session."
      />
    </div>
  )
}
