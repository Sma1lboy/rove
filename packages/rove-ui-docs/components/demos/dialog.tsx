import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogDemo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Delete worktree…</Button>
      {open && (
        <ConfirmDialog
          title="Delete this worktree?"
          body="The branch stays. Uncommitted changes are lost."
          confirmLabel="Delete"
          onConfirm={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
