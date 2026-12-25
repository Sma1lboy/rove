import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useState } from "react"

export default function TextAreaCharacterCount() {
  const [value, setValue] = useState(
    "Round refunds to the cent before they reach the ledger, and add a test for the half-cent case.",
  )
  return (
    <div className="w-full max-w-sm">
      <TextArea label="Commit message" value={value} onChange={setValue} rows={2} max={120} />
    </div>
  )
}
