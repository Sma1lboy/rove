import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { useState } from "react"

export default function NumberFieldLive() {
  const [value, setValue] = useState(4)
  return (
    <>
      <NumberField label="Parallel sessions" value={value} min={1} max={12} live onCommit={setValue} />
      <span className="font-mono text-meta text-muted-foreground">{value} running</span>
    </>
  )
}
