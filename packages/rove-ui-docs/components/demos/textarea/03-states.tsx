import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useState } from "react"

export default function TextAreaStates() {
  const [value, setValue] = useState("")
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <TextArea
        label="Reason"
        value={value}
        onChange={setValue}
        rows={2}
        invalid={value.trim().length === 0}
        placeholder="Say why this session was stopped"
      />
      <TextArea
        label="Locked"
        value="Set by your team. Ask an admin to change it."
        onChange={() => {}}
        rows={2}
        disabled
      />
    </div>
  )
}
