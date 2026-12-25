import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconFolder } from "@tabler/icons-react"
import { useState } from "react"

export default function CheckRowDemo() {
  const [checked, setChecked] = useState(true)
  return (
    <div className="w-full max-w-sm rounded-panel border border-border/60 bg-panel p-edge-2">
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
