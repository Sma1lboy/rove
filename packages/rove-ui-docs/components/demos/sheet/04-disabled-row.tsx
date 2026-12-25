import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"

export default function SheetDisabledRow() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Branch actions</Button>
      {open && (
        <Sheet label="Branch actions" title="fix/refund-rounding" onClose={() => setOpen(false)}>
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow onClick={close}>Create pull request</SheetRow>
              <SheetRow disabled>Merge into main</SheetRow>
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
