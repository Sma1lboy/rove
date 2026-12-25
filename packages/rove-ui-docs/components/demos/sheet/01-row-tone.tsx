import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"

export default function SheetRowTone() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Session actions</Button>
      {open && (
        <Sheet label="Session actions" title="Fix the flaky login test" onClose={() => setOpen(false)}>
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow onClick={close}>Open worktree</SheetRow>
              <SheetRow tone="muted" onClick={close}>
                Copy branch name
              </SheetRow>
              <SheetRow tone="danger" onClick={close}>
                Delete worktree
              </SheetRow>
              <SheetRow tone="action" onClick={close}>
                Create pull request
              </SheetRow>
              <SheetRow tone="cancel" onClick={close}>
                Cancel
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}
