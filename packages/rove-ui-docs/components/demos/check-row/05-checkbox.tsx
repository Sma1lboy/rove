import { Checkbox } from "@sma1lboy/rove-ui/check-row.tsx"
import { useState } from "react"

export default function CheckRowCheckbox() {
  const [checked, setChecked] = useState(true)
  return (
    <div className="flex flex-col gap-3 text-body">
      <label className="flex cursor-pointer items-center gap-2.5">
        <Checkbox checked={checked} onChange={() => setChecked(!checked)} />
        Delete the branch too
      </label>
      <label className="flex items-center gap-2.5 text-muted-foreground">
        <Checkbox checked={false} disabled onChange={() => {}} />
        Delete the remote branch
      </label>
      <label className="flex items-center gap-2.5 text-muted-foreground">
        <Checkbox checked disabled onChange={() => {}} />
        Keep the session history
      </label>
    </div>
  )
}
