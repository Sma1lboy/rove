import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { useState } from "react"

export default function NumberFieldStep() {
  const [value, setValue] = useState(60)
  return <NumberField label="Idle minutes" value={value} min={0} max={240} step={15} onCommit={setValue} />
}
