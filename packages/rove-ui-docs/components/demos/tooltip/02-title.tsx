import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipIconOnly() {
  useEffect(installTooltips, [])
  return (
    <>
      <Button title="Copy branch name">Copy</Button>
      <Button title="Discard the worktree" tone="dangerQuiet">
        Discard
      </Button>
    </>
  )
}
