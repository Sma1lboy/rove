import { Field } from "@sma1lboy/rove-ui/forms/field.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
] as const

export default function FieldSettingsRows() {
  const [engine, setEngine] = useState<string>("claude")
  const [limit, setLimit] = useState(12)
  const [push, setPush] = useState(false)
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Field row label="Default engine" hint="New sessions start with it.">
        <Select filled label="Default engine" value={engine} picks={ENGINES} onPick={setEngine} />
      </Field>
      <Field
        row
        label="Sessions at once"
        hint="Up to 16, one for each core works best."
        error={limit > 8 && "This machine has 8 cores, so pick 8 or fewer."}
      >
        <NumberField label="Sessions at once" value={limit} min={1} max={16} live onCommit={setLimit} />
      </Field>
      <Field row label="Push when a session ends" hint="Off keeps every branch on this machine.">
        <Switch on={push} aria-label="Push when a session ends" onClick={() => setPush(!push)} />
      </Field>
    </div>
  )
}
