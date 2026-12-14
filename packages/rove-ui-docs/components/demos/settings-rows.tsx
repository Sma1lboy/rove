import { Group, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

export default function SettingsRowsDemo() {
  const [notify, setNotify] = useState(true)
  return (
    <div className="w-full max-w-md">
      <Group title="Sessions">
        <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
      </Group>
    </div>
  )
}
