import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverDemo() {
  return (
    <Popover label="3 commits ahead" title="Branch details">
      {() => (
        <div className="flex flex-col gap-1 p-4">
          <strong className="font-semibold text-body">fix/refund-rounding</strong>
          <p className="m-0 text-muted-foreground">3 commits ahead of main, nothing to pull.</p>
        </div>
      )}
    </Popover>
  )
}
