import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogBusy() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Push branch…</Button>
      {open && (
        <ConfirmDialog
          tone="primary"
          title="Push this branch?"
          body="fix/refund-rounding goes to origin. This takes two seconds."
          confirmLabel="push"
          onConfirm={() => new Promise<void>((done) => setTimeout(done, 2000))}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
