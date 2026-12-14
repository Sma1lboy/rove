import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogConfirm() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button tone="danger" onClick={() => setOpen(true)}>
        Delete worktree
      </Button>
      {open && (
        <ConfirmDialog
          title="Delete this worktree?"
          body="The branch stays. Uncommitted changes are lost."
          confirmLabel="delete"
          cancelLabel="Keep it"
          onConfirm={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
