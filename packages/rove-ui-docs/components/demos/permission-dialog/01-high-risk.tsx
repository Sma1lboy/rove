import { type PermissionAnswer, PermissionDialog } from "@sma1lboy/rove-ui/blocks/permission-dialog.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function PermissionDialogHighRisk() {
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState<PermissionAnswer | null>(null)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Ask to delete files</Button>
      {answer && (
        <span className="text-meta text-muted-foreground">{answer === "deny" ? "Denied" : "Allowed once"}</span>
      )}
      {open && (
        <PermissionDialog
          command="rm -rf ~/Library/Caches/shop"
          where="~/code/shop"
          reason="The agent wants to clear a cache that sits outside the project."
          risk="high"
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
