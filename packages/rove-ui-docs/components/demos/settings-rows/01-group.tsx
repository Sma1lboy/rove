import { Group, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

export default function SettingsRowsGroup() {
  const [archive, setArchive] = useState(true)
  return (
    <div className="w-full max-w-md">
      <Group title="Worktrees" hint="Applies to every new session. Existing worktrees keep their `.rove` folder.">
        <Toggle label="Archive merged worktrees" checked={archive} onChange={setArchive} />
      </Group>
    </div>
  )
}
