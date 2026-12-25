import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import { useState } from "react"

export default function PopoverCallbacks() {
  const [opened, setOpened] = useState(0)
  return (
    <>
      <Popover label="Open me" title="Counts how often it opened" onOpen={() => setOpened(opened + 1)}>
        {() => <p className="m-0 p-4">Opened {opened} times.</p>}
      </Popover>
      <span className="text-meta text-muted-foreground">Opened {opened} times</span>
    </>
  )
}
