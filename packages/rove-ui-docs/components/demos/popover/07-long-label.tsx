import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverLongLabel() {
  return (
    <div className="flex w-48">
      <Popover label="feat/refund-rounding-to-the-nearest-cent" title="feat/refund-rounding-to-the-nearest-cent">
        {() => <p className="m-0 p-4 text-muted-foreground">feat/refund-rounding-to-the-nearest-cent</p>}
      </Popover>
    </div>
  )
}
