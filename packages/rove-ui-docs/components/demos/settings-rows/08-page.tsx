import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Choice, Group, IntRow, ReadOnlyRow, Row, TextRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

const BRANCHES = ["main", "develop", "release/2026-12", "staging", "hotfix"].map((value) => ({ value, label: value }))
const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const

export default function SettingsRowsPage() {
  const [theme, setTheme] = useState<string>("system")
  const [size, setSize] = useState(13)
  const [notify, setNotify] = useState(true)
  const [branch, setBranch] = useState("main")
  const [prefix, setPrefix] = useState("feat/")
  return (
    <div className="flex w-full max-w-xl flex-col gap-7">
      <Group title="Look">
        <Choice label="Theme" value={theme} picks={THEMES} onPick={setTheme} />
        <IntRow settingId="font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
      </Group>
      <Group title="Sessions" hint="Applies to every new session.">
        <Toggle
          label="Tell me when a session finishes"
          hint="Sends a notification to this computer and your phone."
          checked={notify}
          onChange={setNotify}
        />
        <Choice label="Base branch" value={branch} picks={BRANCHES} onPick={setBranch} />
        <TextRow
          settingId="branch-prefix"
          label="Branch prefix"
          placeholder="feat/"
          clearLabel="Clear"
          value={prefix}
          onCommit={setPrefix}
        />
      </Group>
      <Group title="About">
        <ReadOnlyRow label="Version" value="1.42.0" />
        <Row label="Clean up worktrees" hint="Removes worktrees whose branch is merged.">
          <Button>Run now</Button>
        </Row>
      </Group>
    </div>
  )
}
