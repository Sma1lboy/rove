import { CheckboxGroup } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
  { value: "opencode", label: "OpenCode" },
] as const

export default function CheckboxSelectAll() {
  const [value, setValue] = useState<string[]>(["claude", "codex"])
  return <CheckboxGroup label="Engines" all="Every engine" columns value={value} picks={ENGINES} onChange={setValue} />
}
