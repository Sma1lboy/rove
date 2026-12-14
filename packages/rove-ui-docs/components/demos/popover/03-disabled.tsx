import { Popover } from "@sma1lboy/rove-ui/popover.tsx"

export default function PopoverDisabled() {
  return (
    <Popover label="Engine: claude" title="Pick an engine" disabled>
      {() => <p className="m-0 px-2 py-1 text-meta">Locked while the session runs.</p>}
    </Popover>
  )
}
