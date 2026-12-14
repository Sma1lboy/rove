import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { useState } from "react"

export default function PopoverCallbacks() {
  const [opened, setOpened] = useState(0)
  return (
    <>
      <Popover label="Open me" title="Counts opens" onOpen={() => setOpened(opened + 1)}>
        {() => <p className="m-0 px-2 py-1 text-meta">Opened {opened + 1} times.</p>}
      </Popover>
      <span className="font-mono text-meta text-muted-foreground">{opened} opens</span>
    </>
  )
}
