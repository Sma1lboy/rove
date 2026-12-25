import { RadioGroup } from "@sma1lboy/rove-ui/forms/radio-group.tsx"
import { useState } from "react"

const WHERE = [
  { value: "worktree", label: "A new worktree", hint: "Its own branch and folder. Other sessions cannot touch it." },
  { value: "here", label: "This folder", hint: "Shares your files, so two sessions can collide." },
  { value: "remote", label: "Another machine", hint: "The agent stays here, the code runs there." },
] as const

export default function RadioGroupDemo() {
  const [value, setValue] = useState<string>("worktree")
  return (
    <div className="w-full max-w-sm">
      <RadioGroup label="Where the session works" value={value} picks={WHERE} onPick={setValue} />
    </div>
  )
}
