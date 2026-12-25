import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { DialogShell } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

const STEPS = Array.from({ length: 24 }, (_, n) => `Step ${n + 1}: move the rounding into refund.ts and run its tests.`)

export default function DialogScrolling() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Review the plan</Button>
      {open && (
        <DialogShell title="Plan for refund rounding" onClose={() => setOpen(false)}>
          <div className={DIALOG_BODY}>
            {STEPS.map((step) => (
              <p key={step} className="text-muted-foreground">
                {step}
              </p>
            ))}
            <div className={ACTIONS}>
              <Button onClick={() => setOpen(false)}>Not yet</Button>
              <Button tone="primary" onClick={() => setOpen(false)}>
                Start
              </Button>
            </div>
          </div>
        </DialogShell>
      )}
    </>
  )
}
