import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { useState } from "react"

const REGIONS = [
  { value: "fra", label: "Frankfurt" },
  { value: "iad", label: "Washington, D.C." },
  { value: "sin", label: "Singapore" },
] as const

export default function ComboboxStates() {
  const [value, setValue] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-3">
      <Combobox
        label="Region"
        placeholder="Pick a region"
        invalid={value === null}
        options={REGIONS}
        value={value}
        onPick={setValue}
      />
      <Combobox label="Region" options={REGIONS} value="sin" onPick={() => {}} disabled />
      <Combobox label="Regions" options={REGIONS} values={["fra", "iad"]} onChange={() => {}} disabled />
    </div>
  )
}
