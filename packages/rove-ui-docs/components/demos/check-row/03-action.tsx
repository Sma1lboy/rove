import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { IconFolder } from "@tabler/icons-react"

export default function CheckRowAction() {
  return (
    <div className="w-full max-w-sm overflow-hidden rounded-md border border-border bg-card">
      <CheckRow
        icon={<IconFolder className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
        name="billing"
        subtitle="Not cloned on this machine"
        checked={false}
        disabled
        onToggle={() => {}}
        right={<Button size="sm">Clone</Button>}
      />
    </div>
  )
}
