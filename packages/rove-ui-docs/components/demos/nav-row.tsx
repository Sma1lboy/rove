import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { IconColumns3, IconMessagePlus, IconRepeat } from "@tabler/icons-react"
import { useState } from "react"

const ROWS = [
  { id: "new", label: "New session", icon: IconMessagePlus, plus: true },
  { id: "kanban", label: "Kanban", icon: IconColumns3 },
  { id: "routines", label: "Routines", icon: IconRepeat },
]

export default function NavRowDemo() {
  const [at, setAt] = useState("kanban")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-md border border-border bg-card p-1.5">
      {ROWS.map((row) => (
        <NavRow key={row.id} icon={row.icon} plus={row.plus} active={at === row.id} onSelect={() => setAt(row.id)}>
          {row.label}
        </NavRow>
      ))}
    </nav>
  )
}
