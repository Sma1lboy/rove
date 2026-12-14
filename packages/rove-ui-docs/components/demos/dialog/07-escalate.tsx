import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ConfirmDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogEscalate() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Delete worktree…</Button>
      {open && (
        <ConfirmDialog
          title="Delete this worktree?"
          body="The branch stays."
          confirmLabel="delete"
          onConfirm={async () => {
            throw new Error("The worktree has uncommitted changes.")
          }}
          escalate={{
            when: () => true,
            label: "delete anyway",
            title: "Delete anyway?",
            body: (err) => `${err instanceof Error ? err.message : String(err)} They will be lost.`,
            run: async () => {},
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
