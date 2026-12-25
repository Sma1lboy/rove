import { Field } from "@sma1lboy/rove-ui/forms/field.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function FieldDemo() {
  const [value, setValue] = useState("fix/refund-rounding")
  const spaced = value.includes(" ")
  return (
    <div className="w-full max-w-xs">
      <Field
        label="Branch"
        required
        inset
        hint="Rove makes the branch when the session starts."
        error={spaced && "A branch name cannot have a space."}
      >
        <TextField
          label="Branch"
          value={value}
          invalid={spaced}
          placeholder="Branch name"
          clearLabel="Clear"
          onChange={setValue}
          onBlur={() => {}}
          onKeyDown={() => {}}
          onClear={() => setValue("")}
        />
      </Field>
    </div>
  )
}
