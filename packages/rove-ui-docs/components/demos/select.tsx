import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
] as const

export default function SelectDemo() {
  const [value, setValue] = useState<string>("claude")
  return <Select label="Engine" value={value} picks={ENGINES} onPick={setValue} />
}
