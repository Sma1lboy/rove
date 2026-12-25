import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"

const SETTINGS = ["Notify when a session finishes", "Play a sound"]

export default function SwitchDemo() {
  const [on, setOn] = useState<readonly string[]>([SETTINGS[0]])
  return (
    <div className="w-full max-w-xs divide-y divide-border/60 rounded-panel border border-border/60 bg-panel px-4">
      {SETTINGS.map((name) => (
        <div key={name} className="flex items-center justify-between gap-3 py-3">
          <span>{name}</span>
          <Switch
            on={on.includes(name)}
            aria-label={name}
            onClick={() => setOn(on.includes(name) ? on.filter((each) => each !== name) : [...on, name])}
          />
        </div>
      ))}
    </div>
  )
}
