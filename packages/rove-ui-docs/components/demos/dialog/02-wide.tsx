import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DialogShell } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogWide() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>View diff</Button>
      {open && (
        <DialogShell wide title="Diff for refund.ts" onClose={() => setOpen(false)}>
          <pre className="m-0 overflow-x-auto font-mono text-meta text-muted-foreground">
            {"- return Math.floor(amount * 100) / 100\n+ return Math.round(amount * 100) / 100"}
          </pre>
        </DialogShell>
      )}
    </>
  )
}
