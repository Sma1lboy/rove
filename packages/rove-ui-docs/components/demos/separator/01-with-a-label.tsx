import { Separator } from "@sma1lboy/rove-ui/display/separator.tsx"

export default function SeparatorLabelDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      <p className="m-0 text-muted-foreground">Ran the tests, 240 passed.</p>
      <Separator>Yesterday</Separator>
      <p className="m-0 text-muted-foreground">Opened a pull request.</p>
      <Separator tip="Monday 21 December, in the billing workspace on the fix/refund-rounding branch">
        <span>Monday 21 December, in the billing workspace on the fix/refund-rounding branch</span>
      </Separator>
      <p className="m-0 text-muted-foreground">Merged it.</p>
    </div>
  )
}
