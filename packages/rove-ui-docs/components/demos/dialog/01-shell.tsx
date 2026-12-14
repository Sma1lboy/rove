import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DialogShell } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogShellExample() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Session details</Button>
      {open && (
        <DialogShell title="Session details" onClose={() => setOpen(false)}>
          <p className="m-0 text-muted-foreground">
            Branch fix/refund-rounding, worktree at ~/code/rove-refunds. Press Escape or click outside to close.
          </p>
        </DialogShell>
      )}
    </>
  )
}
