import { Group, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

export default function SettingsRowsToggle() {
  const [notify, setNotify] = useState(true)
  const [commit, setCommit] = useState(false)
  return (
    <div className="w-full max-w-md">
      <Group>
        <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
        <Toggle
          label="Auto-commit on finish"
          hint="Commits the diff with a generated message."
          checked={commit}
          onChange={setCommit}
        />
        <Toggle label="Sync across machines" checked={false} disabled onChange={() => {}} />
      </Group>
    </div>
  )
}
