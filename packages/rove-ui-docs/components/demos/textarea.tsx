import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useState } from "react"

export default function TextAreaDemo() {
  const [value, setValue] = useState("")
  return (
    <div className="w-full max-w-sm">
      <TextArea
        label="What should the session do"
        value={value}
        onChange={setValue}
        placeholder="Describe the change. A new line makes the box taller."
      />
    </div>
  )
}
