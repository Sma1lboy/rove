import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { useState } from "react"

export default function NumberFieldAtTheLimit() {
  const [value, setValue] = useState(12)
  return (
    <>
      <NumberField label="Parallel sessions" value={value} min={1} max={12} onCommit={setValue} />
      <span className="text-meta text-muted-foreground">1 to 12</span>
    </>
  )
}
