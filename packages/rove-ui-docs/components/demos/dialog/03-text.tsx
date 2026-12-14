import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogText() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("Refunds round to the cent")
  return (
    <>
      <Button onClick={() => setOpen(true)}>Rename session</Button>
      <span className="text-meta text-muted-foreground">{name}</span>
      {open && (
        <TextDialog
          title="Rename session"
          initial={name}
          submitLabel="Rename"
          onSubmit={async (value) => setName(value)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
