import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { IconClock, IconColumns3, IconMessage } from "@tabler/icons-react"
import { useState } from "react"

const PAGES = [
  ["Sessions", IconMessage],
  ["Kanban", IconColumns3],
  ["Routines", IconClock],
] as const

export default function NavRowDemo() {
  const [page, setPage] = useState("Sessions")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-md border border-border bg-card p-1">
      {PAGES.map(([name, icon]) => (
        <NavRow key={name} icon={icon} active={page === name} onSelect={() => setPage(name)}>
          {name}
        </NavRow>
      ))}
    </nav>
  )
}
