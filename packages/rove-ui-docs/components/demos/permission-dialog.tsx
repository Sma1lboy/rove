import { type PermissionAnswer, PermissionDialog } from "@sma1lboy/rove-ui/blocks/permission-dialog.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const SAID: Record<PermissionAnswer, string> = {
  once: "Allowed once",
  session: "Allowed for this session",
  always: "Always allowed",
  deny: "Denied",
}

export default function PermissionDialogDemo() {
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState<PermissionAnswer | null>(null)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Ask for permission</Button>
      {answer && <span className="text-meta text-muted-foreground">{SAID[answer]}</span>}
      {open && (
        <PermissionDialog
          command="bun test billing --bail"
          where="~/code/shop"
          reason="The agent wants to check that the refund fix passes."
          onAnswer={(next) => {
            setAnswer(next)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
