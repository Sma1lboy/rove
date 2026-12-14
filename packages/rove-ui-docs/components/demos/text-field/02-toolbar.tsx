import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

export default function TextFieldToolbar() {
  const [value, setValue] = useState("fix/login-flake")
  return (
    <TextField
      toolbar
      label="Branch"
      value={value}
      clearLabel="Clear"
      onChange={setValue}
      onBlur={() => {}}
      onKeyDown={() => {}}
      onClear={() => setValue("")}
    />
  )
}
