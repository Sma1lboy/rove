import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SHEET_LIST, Sheet, SheetCheck, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"

export default function SheetStackedRows() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Merge options</Button>
      {open && (
        <Sheet label="Merge options" title="Merge options" onClose={() => setOpen(false)}>
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow stacked aria-pressed onClick={close}>
                <span className="flex items-center">
                  Squash and merge
                  <SheetCheck />
                </span>
                <span className="text-meta text-subtle-foreground">One commit on main</span>
              </SheetRow>
              <SheetRow stacked onClick={close}>
                <span>Rebase and merge</span>
                <span className="text-meta text-subtle-foreground">Keeps every commit, no merge commit</span>
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}
