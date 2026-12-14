import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconFolder } from "@tabler/icons-react"
import { useState } from "react"

export default function CheckRowDemo() {
  const [checked, setChecked] = useState(true)
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-md border border-border bg-card">
      <CheckRow
        icon={<IconFolder className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
        name="rove"
        subtitle="~/code/rove"
        checked={checked}
        onToggle={() => setChecked(!checked)}
      />
    </div>
  )
}
