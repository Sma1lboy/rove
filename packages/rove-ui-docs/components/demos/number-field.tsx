import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { useState } from "react"

export default function NumberFieldDemo() {
  const [value, setValue] = useState(13)
  return <NumberField label="Font size" value={value} min={10} max={24} onCommit={setValue} />
}
