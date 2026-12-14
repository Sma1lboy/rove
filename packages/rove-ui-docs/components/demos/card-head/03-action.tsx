import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { IconBrandGithub } from "@tabler/icons-react"
import { useState } from "react"

export default function CardHeadAction() {
  const [on, setOn] = useState(true)
  return (
    <div className="w-full max-w-md rounded-md border border-border bg-card p-3">
      <CardHead
        mark={<IconBrandGithub className="size-5 flex-none" aria-hidden="true" />}
        name="GitHub"
        badge={on ? <Chip tone="success">connected</Chip> : undefined}
        note="Clone, push and open pull requests from any session."
      >
        <Button tone={on ? "dangerQuiet" : "primary"} onClick={() => setOn(!on)}>
          {on ? "Disconnect" : "Connect"}
        </Button>
      </CardHead>
    </div>
  )
}
