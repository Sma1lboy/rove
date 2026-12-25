import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverAlignEnd() {
  return (
    <Popover label="Aligned to the end" title="Branch details" align="end">
      {() => <p className="m-0 p-4 text-muted-foreground">fix/refund-rounding is 3 commits ahead of main.</p>}
    </Popover>
  )
}
