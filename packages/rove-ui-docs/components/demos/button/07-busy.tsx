import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function ButtonBusy() {
  const [busy, setBusy] = useState(false)
  const save = () => {
    setBusy(true)
    window.setTimeout(() => setBusy(false), 1600)
  }
  return (
    <>
      <Button tone="primary" busy={busy} onClick={save}>
        Save changes
      </Button>
      <Button>Cancel</Button>
    </>
  )
}
