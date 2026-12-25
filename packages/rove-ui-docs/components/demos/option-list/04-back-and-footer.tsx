import { OptionList } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const BRANCHES = [
  { id: "main", label: "main" },
  { id: "feat/refunds", label: "feat/refunds" },
]

export default function OptionListBackAndFooter() {
  const [branch, setBranch] = useState("main")
  return (
    <div className="w-64 rounded-overlay border-hairline border-border/60 bg-popover shadow-popover">
      <OptionList
        autoFocus={false}
        heading="Base branch"
        options={BRANCHES}
        value={branch}
        onPick={setBranch}
        onBack={() => {}}
        footer={
          <p className="m-0 px-2.5 pt-1 pb-1.5 text-meta text-muted-foreground">
            New worktrees start from this branch.
          </p>
        }
      />
    </div>
  )
}
