import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SHEET_LIST, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"

export default function SheetCustomHeader() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Review diff</Button>
      {open && (
        <Sheet
          label="Review diff"
          onClose={() => setOpen(false)}
          header={(close) => (
            <div className="flex items-center justify-between px-5 pt-2 pb-2">
              <span className="font-semibold text-title">3 files changed</span>
              <Button size="sm" onClick={close}>
                Done
              </Button>
            </div>
          )}
        >
          {(close) => (
            <div className={SHEET_LIST}>
              <SheetRow onClick={close}>src/refund.ts</SheetRow>
              <SheetRow onClick={close}>src/refund.test.ts</SheetRow>
              <SheetRow onClick={close}>CHANGELOG.md</SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}
