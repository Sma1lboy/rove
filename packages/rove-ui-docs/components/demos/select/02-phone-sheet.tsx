import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { useState } from "react"

const BRANCHES = [
  { value: "main", label: "main" },
  { value: "develop", label: "develop" },
  { value: "release", label: "release" },
] as const

export default function SelectPhoneSheet() {
  const [value, setValue] = useState<string>("main")
  return <Select label="Base branch" value={value} picks={BRANCHES} onPick={setValue} narrow={() => true} />
}
