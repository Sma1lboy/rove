import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function TextFieldPlaceholder() {
  const [value, setValue] = useState("")
  return (
    <TextField
      label="Branch"
      value={value}
      placeholder="Branch name"
      clearLabel="Clear"
      onChange={setValue}
      onBlur={() => {}}
      onKeyDown={() => {}}
      onClear={() => setValue("")}
    />
  )
}
