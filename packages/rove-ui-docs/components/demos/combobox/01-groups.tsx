import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { useState } from "react"

const MODELS = [
  {
    heading: "Claude",
    options: [
      { value: "fable", label: "Fable 5.2", detail: "Slow and careful. For design and hard bugs.", icon: "sparkles" },
      { value: "opus", label: "Opus 5.6", detail: "The default for most sessions.", icon: "sparkles" },
      { value: "sonnet", label: "Sonnet 5.6", detail: "Quick edits and searches.", icon: "bolt" },
    ],
  },
  {
    heading: "Others",
    options: [
      { value: "gpt", label: "GPT-5.4 Codex", detail: "Runs through the Codex CLI.", icon: "terminal" },
      { value: "neon", label: "Gemini 4 Neon", detail: "Cheap for large mechanical changes.", icon: "flame" },
      { value: "local", label: "Local model", detail: "Not set up on this machine.", icon: "cpu", disabled: true },
    ],
  },
] as const

export default function ComboboxGroups() {
  const [value, setValue] = useState<string | null>(null)
  return <Combobox label="Model" placeholder="Pick a model" options={MODELS} value={value} onPick={setValue} />
}
