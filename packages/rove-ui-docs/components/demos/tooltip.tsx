import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipDemo() {
  useEffect(installTooltips, [])
  return <Button title="Starts a session in a new worktree">Hover or focus me</Button>
}
