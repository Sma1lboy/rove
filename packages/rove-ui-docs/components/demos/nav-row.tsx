import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { useState } from "react"

const PAGES = [
  ["Sessions", "message"],
  ["Kanban", "layout-kanban"],
  ["Routines", "clock"],
] as const

export default function NavRowDemo() {
  const [page, setPage] = useState("Sessions")
  return (
    <nav className="flex w-56 flex-col gap-0.5 rounded-panel border border-border/60 bg-panel p-edge-2">
      {PAGES.map(([name, icon]) => (
        <NavRow key={name} icon={icon} active={page === name} onSelect={() => setPage(name)}>
          {name}
        </NavRow>
      ))}
    </nav>
  )
}
