import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChoiceDialog } from "@sma1lboy/rove-ui/dialog.tsx"
import { useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "opencode", label: "OpenCode" },
]

export default function DialogChoice() {
  const [open, setOpen] = useState(false)
  const [engine, setEngine] = useState("claude")
  return (
    <>
      <Button onClick={() => setOpen(true)}>Switch engine</Button>
      <span className="text-meta text-muted-foreground">{engine}</span>
      {open && (
        <ChoiceDialog
          title="Switch engine"
          choices={ENGINES}
          current={engine}
          onPick={async (value) => setEngine(value)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
