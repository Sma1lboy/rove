import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverNarrow() {
  return (
    <Popover label="Opens as a sheet" title="Branch details" narrow>
      {() => <p className="m-0 px-5 pb-3 text-muted-foreground">fix/refund-rounding is 3 commits ahead of main.</p>}
    </Popover>
  )
}
