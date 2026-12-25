import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipIconOnly() {
  useEffect(installTooltips, [])
  return (
    <div className="flex gap-1">
      <Button variant="icon" title="Copy branch name">
        <Icon name="copy" />
      </Button>
      <Button variant="icon" title="Open the pull request">
        <Icon name="git-pull-request" />
      </Button>
      <Button variant="icon" title="Delete the worktree. The branch stays, uncommitted changes are lost.">
        <Icon name="delete" />
      </Button>
    </div>
  )
}
