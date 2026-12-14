import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverAlignEnd() {
  return (
    <Popover label="Aligned to the end" title="Branch info" align="end">
      {() => <p className="m-0 w-48 px-2 py-1 text-meta text-muted-foreground">feat/refunds is 3 commits ahead.</p>}
    </Popover>
  )
}
