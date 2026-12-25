import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogUnsaved() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit commit message</Button>
      {open && (
        <TextDialog
          multiline
          title="Commit message"
          initial="Round refunds to the nearest cent"
          submitLabel="Save"
          unsaved={{
            title: "Discard your changes?",
            body: "The commit message goes back to what it was.",
            discard: "Discard",
            keep: "Keep editing",
          }}
          onSubmit={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
