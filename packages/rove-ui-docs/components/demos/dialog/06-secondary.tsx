import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogSecondary() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Close session</Button>
      {open && (
        <ConfirmDialog
          title="Close this session?"
          body="You can also delete its worktree and branch."
          confirmLabel="close session"
          secondary={{ label: "close and delete worktree", onConfirm: async () => {} }}
          onConfirm={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
