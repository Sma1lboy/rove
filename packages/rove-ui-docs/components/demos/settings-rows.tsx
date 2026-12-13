import { Choice, Group, IntRow, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "gemini", label: "Gemini" },
] as const

export default function SettingsRowsDemo() {
  const [notify, setNotify] = useState(true)
  const [engine, setEngine] = useState<string>("claude")
  const [size, setSize] = useState(13)
  return (
    <div className="w-full max-w-md">
      <Group title="Sessions">
        <Toggle label="Notify when a session finishes" checked={notify} onChange={setNotify} />
        <Choice label="Default engine" value={engine} picks={ENGINES} onPick={setEngine} />
        <IntRow settingId="font-size" label="Font size" value={size} min={10} max={24} onCommit={setSize} />
      </Group>
    </div>
  )
}
