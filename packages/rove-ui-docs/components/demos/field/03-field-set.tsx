import { Checkbox } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { Field, Fieldset } from "@sma1lboy/rove-ui/forms/field.tsx"
import { RadioGroup } from "@sma1lboy/rove-ui/forms/radio-group.tsx"
import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useState } from "react"

const WHEN = [
  { value: "always", label: "Every time" },
  { value: "failed", label: "Only when a check fails" },
  { value: "never", label: "Never" },
] as const

export default function FieldFieldSet() {
  const [when, setWhen] = useState<string>("failed")
  const [note, setNote] = useState("")
  const [copy, setCopy] = useState(false)
  return (
    <div className="w-full max-w-sm">
      <Fieldset legend="Review requests" hint="What Rove sends when a session opens a pull request.">
        <Field label="Ask for a review">
          <RadioGroup label="Ask for a review" value={when} picks={WHEN} onPick={setWhen} />
        </Field>
        <Field label="Message" note="Optional" side={`${note.length} / 200`}>
          <TextArea
            label="Message"
            value={note}
            onChange={setNote}
            rows={2}
            placeholder="Shown at the top of the request"
          />
        </Field>
        <Checkbox checked={copy} onChange={setCopy} label="Send me a copy" />
      </Fieldset>
    </div>
  )
}
