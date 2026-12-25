import { installTooltips } from "@sma1lboy/rove-ui/tooltip.ts"
import { useEffect } from "react"

export default function TooltipDataTip() {
  useEffect(installTooltips, [])
  return (
    <button
      type="button"
      data-tip="Three commits ahead of main"
      className="rounded-control bg-[color-mix(in_oklab,var(--primary)_12%,var(--panel))] px-2.5 py-0.5 font-mono text-meta text-[color-mix(in_oklab,var(--primary)_85%,var(--foreground))]"
    >
      fix/refund-rounding
    </button>
  )
}
