import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function TextFieldInvalid() {
  const [value, setValue] = useState("fix login")
  const spaced = value.includes(" ")
  return (
    <div className="flex flex-col gap-1.5">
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
      {spaced && <ErrorLine className="pl-3.5">A branch name cannot have a space.</ErrorLine>}
    </div>
  )
}
