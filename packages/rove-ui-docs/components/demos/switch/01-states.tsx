import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"

export default function SwitchStates() {
  const [on, setOn] = useState(false)
  return (
    <>
      <Switch on={on} aria-label="Auto-commit" onClick={() => setOn(!on)} />
      <Switch on aria-label="Notify on finish" onClick={() => {}} />
    </>
  )
}
