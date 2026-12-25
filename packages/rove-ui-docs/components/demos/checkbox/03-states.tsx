import { Checkbox } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { useState } from "react"

export default function CheckboxStates() {
  const [terms, setTerms] = useState(false)
  return (
    <div className="flex flex-col gap-2.5">
      <Checkbox checked={terms} invalid={!terms} onChange={setTerms} label="I have read the release notes" />
      <Checkbox checked="mixed" onChange={() => {}} label="Some sessions selected" />
      <Checkbox checked disabled onChange={() => {}} label="Managed by your team" />
      <Checkbox checked={false} disabled onChange={() => {}} label="Not available on this plan" />
    </div>
  )
}
