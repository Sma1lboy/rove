import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function CardHeadWraps() {
  return (
    <div className="w-full max-w-xs rounded-panel border-hairline border-border/60 bg-panel p-4">
      <CardHead
        mark={
          <span className="grid size-10 flex-none place-items-center rounded-item bg-control">
            <Icon name="brand-github" size="lg" />
          </span>
        }
        name="GitHub"
        badge={<Chip tone="warning">sign in again</Chip>}
        note="The saved token has expired. Sessions cannot push or open pull requests until you sign in again."
      >
        <Button>Remove</Button>
        <Button tone="primary">Sign in</Button>
      </CardHead>
    </div>
  )
}
