import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogTextMultiline() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit pull request body</Button>
      {open && (
        <TextDialog
          multiline
          allowEmpty
          title="Pull request body"
          initial={"Rounds refunds to the nearest cent.\n\nAdds a regression test."}
          submitLabel="Save"
          cancelLabel="Discard"
          onSubmit={async () => {}}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
