import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const BRANCHES = [
  { id: "main", label: "main" },
  { id: "feat/refunds", label: "feat/refunds" },
  { id: "old/checkout-v1", label: "old/checkout-v1", dim: true },
  { id: "new", label: "New branch…", pinned: true },
]

export default function OptionListPinnedAndDim() {
  const [branch, setBranch] = useState("main")
  return (
    <div className="w-64 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <OptionList autoFocus={false} heading="Base branch" options={BRANCHES} value={branch} onPick={setBranch} />
    </div>
  )
}
