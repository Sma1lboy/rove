import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { useState } from "react"

const BRANCHES = [
  { value: "main", label: "main" },
  { value: "refunds", label: "feat/refunds-round-half-up-and-keep-the-customer-currency" },
  { value: "login", label: "fix/login-redirect" },
] as const

export default function SelectLongLabel() {
  const [value, setValue] = useState<string>("refunds")
  return (
    <div className="flex w-full max-w-48 justify-center">
      <Select label="Base branch" value={value} picks={BRANCHES} onPick={setValue} />
    </div>
  )
}
