import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { useEffect, useState } from "react"

const BRANCHES = ["main", "develop", "fix/refund-rounding", "feat/phone-voice"].map((name) => ({
  value: name,
  label: name,
}))

export default function ComboboxLoading() {
  const [value, setValue] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 2400)
    return () => clearTimeout(timer)
  }, [])
  return (
    <Combobox
      label="Base branch"
      placeholder="Search branches"
      options={ready ? BRANCHES : []}
      loading={!ready && "Reading branches from origin"}
      value={value}
      onPick={setValue}
    />
  )
}
