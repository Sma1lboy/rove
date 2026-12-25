import { Choice, Group, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

const WHEN = [
  { value: "always", label: "Always" },
  { value: "ask", label: "Ask first" },
] as const

export default function SettingsRowsLongLabel() {
  const [keep, setKeep] = useState(true)
  const [push, setPush] = useState<string>("ask")
  return (
    <div className="w-full max-w-md">
      <Group>
        <Toggle
          label="Keep the worktree of a session after its branch has been merged into main"
          hint="Merged worktrees stay on disk until you delete them by hand. Each one holds a full copy of the repository, so this can use a lot of space."
          checked={keep}
          onChange={setKeep}
        />
        <Choice
          label="Push the branch to the remote when a session finishes"
          value={push}
          picks={WHEN}
          onPick={setPush}
        />
      </Group>
    </div>
  )
}
