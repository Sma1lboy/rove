import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { hideTip, showTip } from "@sma1lboy/rove-ui/tooltip.ts"

export default function TooltipByHand() {
  return (
    <Button
      onClick={(e) => showTip(e.currentTarget, "Copied fix/refund-rounding", "right")}
      onMouseLeave={hideTip}
      onBlur={hideTip}
    >
      Copy branch name
    </Button>
  )
}
