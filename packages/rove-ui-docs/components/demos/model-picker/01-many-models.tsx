import { ModelPicker } from "@sma1lboy/rove-ui/ai/model-picker.tsx"
import { useState } from "react"

const MODELS = [
  { id: "opus", name: "Opus", provider: "Anthropic", context: "200k" },
  { id: "sonnet", name: "Sonnet", provider: "Anthropic", context: "200k", badge: "New" },
  { id: "haiku", name: "Haiku", provider: "Anthropic", context: "200k" },
  { id: "gpt", name: "GPT", provider: "OpenAI", context: "400k" },
  { id: "gpt-mini", name: "GPT mini", provider: "OpenAI", context: "400k" },
  { id: "gemini-pro", name: "Gemini Pro", provider: "Google", context: "1M" },
  { id: "gemini-flash", name: "Gemini Flash", provider: "Google", context: "1M" },
  { id: "deepseek", name: "DeepSeek", provider: "DeepSeek", context: "128k" },
  { id: "qwen", name: "Qwen Coder", provider: "Alibaba", context: "256k" },
  { id: "llama", name: "Llama", provider: "Local", context: "32k" },
]

export default function ModelPickerManyModels() {
  const [model, setModel] = useState("opus")
  return <ModelPicker models={MODELS} value={model} onPick={setModel} />
}
