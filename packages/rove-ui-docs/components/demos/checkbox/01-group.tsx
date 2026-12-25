import { CheckboxGroup } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { useState } from "react"

const EVENTS = [
  { value: "done", label: "A session finishes" },
  { value: "blocked", label: "A session asks a question" },
  { value: "failed", label: "A check fails", hint: "Only checks on a pull request you opened." },
  { value: "digest", label: "Weekly digest", disabled: true },
] as const

export default function CheckboxGroupDemo() {
  const [value, setValue] = useState<string[]>(["done", "blocked"])
  return <CheckboxGroup label="Notify me when" value={value} picks={EVENTS} onChange={setValue} />
}
