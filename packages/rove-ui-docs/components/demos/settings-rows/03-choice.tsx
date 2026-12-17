import { Choice, Group } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
] as const

const BRANCHES = [
  { value: "main", label: "main" },
  { value: "develop", label: "develop" },
  { value: "release/2026-12", label: "release/2026-12" },
  { value: "staging", label: "staging" },
  { value: "hotfix", label: "hotfix" },
] as const

export default function SettingsRowsChoice() {
  const [engine, setEngine] = useState<string>("claude")
  const [branch, setBranch] = useState<string>("main")
  return (
    <div className="w-full max-w-md">
      <Group>
        <Choice
          label="Default engine"
          hint="A few short options sit side by side."
          value={engine}
          picks={ENGINES}
          onPick={setEngine}
        />
        <Choice
          label="Base branch"
          hint="Many or long options fall back to a menu."
          value={branch}
          picks={BRANCHES}
          onPick={setBranch}
        />
      </Group>
    </div>
  )
}
