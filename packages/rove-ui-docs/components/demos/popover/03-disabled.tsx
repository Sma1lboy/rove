import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverDisabled() {
  return (
    <Popover label="Engine: claude" title="The engine is locked while the session runs" disabled>
      {() => null}
    </Popover>
  )
}
