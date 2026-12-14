import { Group, TextRow } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

export default function SettingsRowsTextRow() {
  const [prefix, setPrefix] = useState("feat/")
  const [shell, setShell] = useState("/bin/zsh")
  return (
    <div className="w-full max-w-md">
      <Group>
        <TextRow
          settingId="branch-prefix"
          label="Branch prefix"
          placeholder="feat/"
          clearLabel="Clear"
          value={prefix}
          sample={(draft) => `${draft}refund-rounding`}
          onCommit={setPrefix}
        />
        <TextRow
          settingId="shell"
          label="Shell"
          clearLabel="Clear"
          value={shell}
          suggest={["/bin/zsh", "/bin/bash", "/usr/bin/fish"]}
          onCommit={setShell}
        />
      </Group>
    </div>
  )
}
