import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { TextDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

export default function DialogError() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Rename branch</Button>
      {open && (
        <TextDialog
          title="Rename branch"
          initial="main"
          submitLabel="rename"
          onSubmit={async () => {
            throw new Error("A branch named main already exists.")
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
