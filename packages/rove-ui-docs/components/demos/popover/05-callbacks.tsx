import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { useState } from "react"

export default function PopoverCallbacks() {
  const [opened, setOpened] = useState(0)
  const [closed, setClosed] = useState(0)
  return (
    <>
      <Popover
        label="Open me"
        title="Counts how often it opened and closed"
        onOpen={() => setOpened(opened + 1)}
        onClose={() => setClosed(closed + 1)}
      >
        {() => <p className="m-0 p-4">Opened {opened} times.</p>}
      </Popover>
      <span className="text-meta text-muted-foreground tabular-nums">
        Opened {opened} times, closed {closed} times
      </span>
    </>
  )
}
