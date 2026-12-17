import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { PickSheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
] as const

export default function SheetDemo() {
  const [open, setOpen] = useState(false)
  const [engine, setEngine] = useState<string>("claude")
  return (
    <>
      <Button onClick={() => setOpen(true)}>Engine: {engine}</Button>
      {open && (
        <PickSheet title="Engine" value={engine} picks={ENGINES} onPick={setEngine} onClose={() => setOpen(false)} />
      )}
    </>
  )
}
