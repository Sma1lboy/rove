import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconGitBranch } from "@tabler/icons-react"
import { useState } from "react"

export default function CheckRowWithoutSubtitle() {
  const [checked, setChecked] = useState(false)
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-md border border-border bg-card">
      <CheckRow
        icon={<IconGitBranch className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
        name="fix/refund-rounding"
        checked={checked}
        onToggle={() => setChecked(!checked)}
      />
    </div>
  )
}
