import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"

export default function SwitchDemo() {
  const [on, setOn] = useState(true)
  return <Switch on={on} aria-label="Notifications" onClick={() => setOn(!on)} />
}
