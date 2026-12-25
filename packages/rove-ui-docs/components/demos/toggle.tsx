import { ToggleGroup } from "@sma1lboy/rove-ui/forms/toggle.tsx"
import { useState } from "react"

const MARKS = [
  { value: "bold", label: "Bold", icon: "bold" },
  { value: "italic", label: "Italic", icon: "italic" },
  { value: "strike", label: "Strikethrough", icon: "strikethrough" },
  { value: "code", label: "Code", icon: "code" },
] as const

export default function ToggleDemo() {
  const [value, setValue] = useState<string[]>(["bold"])
  return <ToggleGroup label="Text style" iconOnly value={value} picks={MARKS} onChange={setValue} />
}
