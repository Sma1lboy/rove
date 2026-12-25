import { Checkbox } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { useState } from "react"

export default function CheckboxDemo() {
  const [push, setPush] = useState(true)
  return (
    <Checkbox
      checked={push}
      onChange={setPush}
      label="Push the branch when the session ends"
      hint="Rove pushes to origin and leaves the pull request to you."
    />
  )
}
