import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconGitBranch } from "@tabler/icons-react"
import { useState } from "react"

export default function CheckRowWithoutSubtitle() {
  const [checked, setChecked] = useState(false)
  return (
    <div className="w-full max-w-sm rounded-panel border border-border/60 bg-panel p-edge-2">
      <CheckRow
        icon={<IconGitBranch className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
        name="fix/refund-rounding"
        checked={checked}
        onToggle={() => setChecked(!checked)}
      />
    </div>
  )
}
