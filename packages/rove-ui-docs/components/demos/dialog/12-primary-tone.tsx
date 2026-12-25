import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogPrimaryTone() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Merge branch…</Button>
      {open && (
        <ConfirmDialog
          tone="primary"
          title="Merge this branch?"
          body="fix/refund-rounding goes into main."
          confirmLabel="merge"
          onConfirm={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
