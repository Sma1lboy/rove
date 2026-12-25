import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconGitBranch } from "@tabler/icons-react"
import { useState } from "react"

export default function CheckRowLongName() {
  const [checked, setChecked] = useState(true)
  return (
    <div className="w-full max-w-sm rounded-panel border border-border/60 bg-panel p-2.5">
      <CheckRow
        icon={<IconGitBranch className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
        name="fix/refunds-round-half-up-and-keep-the-customer-currency"
        subtitle="~/code/rove/.worktrees/refunds-round-half-up-and-keep-the-customer-currency"
        checked={checked}
        onToggle={() => setChecked(!checked)}
        right={<Button size="sm">Open</Button>}
      />
    </div>
  )
}
