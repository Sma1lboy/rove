import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { IconColumns3, IconRepeat } from "@tabler/icons-react"
import { useState } from "react"

export default function NavRowActive() {
  const [at, setAt] = useState("kanban")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-md border border-border bg-card p-1.5">
      <NavRow icon={IconColumns3} active={at === "kanban"} onSelect={() => setAt("kanban")}>
        Kanban
      </NavRow>
      <NavRow icon={IconRepeat} active={at === "routines"} onSelect={() => setAt("routines")}>
        Routines
      </NavRow>
    </nav>
  )
}
