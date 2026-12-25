import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function CardHeadMark() {
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel p-edge-5">
      <CardHead
        mark={
          <span className="grid size-10 flex-none place-items-center rounded-item bg-control">
            <Icon name="brand-github" size="lg" />
          </span>
        }
        name="GitHub"
        note="Clone, push and open pull requests from any session."
      />
    </div>
  )
}
