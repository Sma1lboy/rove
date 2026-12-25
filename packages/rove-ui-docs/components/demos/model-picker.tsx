import { ModelPicker } from "@sma1lboy/rove-ui/ai/model-picker.tsx"
import { useState } from "react"

const MODELS = [
  { id: "opus", name: "Opus", note: "Best for hard problems", context: "200k" },
  { id: "sonnet", name: "Sonnet", note: "Fast and good at everyday work", context: "200k", badge: "New" },
  { id: "haiku", name: "Haiku", note: "Quickest, for small edits", context: "200k" },
  { id: "local", name: "Local", note: "Not installed", disabled: true },
]

export default function ModelPickerDemo() {
  const [model, setModel] = useState("sonnet")
  return <ModelPicker models={MODELS} value={model} onPick={setModel} />
}
