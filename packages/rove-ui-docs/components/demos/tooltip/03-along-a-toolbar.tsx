import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

const TOOLS: readonly (readonly [IconName, string])[] = [
  ["edit", "Rename the session"],
  ["file-search", "Search this chat"],
  ["file-diff", "Open the diff"],
  ["close", "Close the pane"],
]

export default function TooltipAlongAToolbar() {
  useEffect(installTooltips, [])
  return (
    <div className="flex items-center gap-1">
      {TOOLS.map(([icon, tip]) => (
        <Button key={icon} variant="icon" data-tip={tip} aria-label={tip}>
          <Icon name={icon} />
        </Button>
      ))}
    </div>
  )
}
