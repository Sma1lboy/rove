import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { useState } from "react"

export default function NavRowActive() {
  const [at, setAt] = useState("kanban")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-edge-2">
      <NavRow icon="layout-kanban" active={at === "kanban"} onSelect={() => setAt("kanban")}>
        Kanban
      </NavRow>
      <NavRow icon="repeat" active={at === "routines"} onSelect={() => setAt("routines")}>
        Routines
      </NavRow>
    </nav>
  )
}
