import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipDataTip() {
  useEffect(installTooltips, [])
  return (
    <button type="button" data-tip="Three commits ahead of main" className="text-muted-foreground">
      feat/refund-rounding
    </button>
  )
}
