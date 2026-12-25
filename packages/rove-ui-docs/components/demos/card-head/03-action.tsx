import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

export default function CardHeadAction() {
  const [on, setOn] = useState(true)
  return (
    <div className="w-full max-w-md rounded-panel border-hairline border-border/60 bg-panel p-edge-5">
      <CardHead
        mark={
          <span className="grid size-10 flex-none place-items-center rounded-item bg-control">
            <Icon name="brand-github" size="lg" />
          </span>
        }
        name="GitHub"
        badge={on ? <Chip tone="success">connected</Chip> : undefined}
        note="Clone, push and open pull requests."
      >
        <Button tone={on ? "dangerQuiet" : "primary"} onClick={() => setOn(!on)}>
          {on ? "Disconnect" : "Connect"}
        </Button>
      </CardHead>
    </div>
  )
}
