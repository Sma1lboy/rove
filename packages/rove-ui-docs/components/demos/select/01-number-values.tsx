import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { useState } from "react"

const PARALLEL = [
  { value: 1, label: "1 session" },
  { value: 2, label: "2 sessions" },
  { value: 4, label: "4 sessions" },
  { value: 8, label: "8 sessions" },
] as const

export default function SelectNumberValues() {
  const [value, setValue] = useState<number>(4)
  return <Select label="Parallel sessions" value={value} picks={PARALLEL} onPick={setValue} />
}
