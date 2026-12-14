import { Group, IntRow } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

export default function SettingsRowsIntRow() {
  const [size, setSize] = useState(13)
  const [parallel, setParallel] = useState(4)
  return (
    <div className="w-full max-w-md">
      <Group>
        <IntRow settingId="font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
        <IntRow
          settingId="parallel"
          label="Parallel sessions"
          hint="Changes apply as you type."
          value={parallel}
          min={1}
          max={16}
          step={1}
          live
          onCommit={setParallel}
        />
      </Group>
    </div>
  )
}
