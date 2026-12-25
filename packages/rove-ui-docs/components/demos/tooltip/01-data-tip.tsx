import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipDataTip() {
  useEffect(installTooltips, [])
  return (
    <button
      type="button"
      data-tip="Three commits ahead of main"
      className="rounded-control bg-primary-soft px-2.5 py-0.5 font-mono text-meta text-primary"
    >
      fix/refund-rounding
    </button>
  )
}
