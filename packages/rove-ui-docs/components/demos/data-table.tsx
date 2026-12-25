import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { type Column, DataTable } from "@sma1lboy/rove-ui/display/data-table.tsx"
import { useState } from "react"

interface Session {
  id: string
  title: string
  owner: string
  state: "Running" | "Needs you" | "Done"
  cost: number
  minutes: number
}

const SESSIONS: Session[] = [
  { id: "s1", title: "Faster cold start", owner: "Ada Lovelace", state: "Running", cost: 1.82, minutes: 14 },
  { id: "s2", title: "Fix the login redirect", owner: "Lin Chen", state: "Needs you", cost: 0.47, minutes: 62 },
  { id: "s3", title: "Rounding in refunds", owner: "Sam Ortiz", state: "Done", cost: 3.05, minutes: 190 },
  { id: "s4", title: "把设置页搬到新的卡片布局", owner: "王小明", state: "Done", cost: 0.91, minutes: 2 },
]
const TONE = { Running: "success", "Needs you": "warning", Done: "muted" } as const

const COLUMNS: Column<Session>[] = [
  {
    id: "title",
    header: "Session",
    sort: (a, b) => a.title.localeCompare(b.title),
    cell: (row) => <span className="font-medium">{row.title}</span>,
  },
  {
    id: "owner",
    header: "Owner",
    sort: (a, b) => a.owner.localeCompare(b.owner),
    cell: (row) => (
      <span className="inline-flex items-center gap-2">
        <Avatar name={row.owner} size="xs" />
        <span className="whitespace-nowrap">{row.owner}</span>
      </span>
    ),
  },
  { id: "state", header: "State", cell: (row) => <Chip tone={TONE[row.state]}>{row.state}</Chip> },
  { id: "cost", header: "Cost", end: true, sort: (a, b) => a.cost - b.cost, cell: (row) => `$${row.cost.toFixed(2)}` },
  {
    id: "minutes",
    header: "Last active",
    end: true,
    sort: (a, b) => a.minutes - b.minutes,
    cell: (row) => (row.minutes < 60 ? `${row.minutes}m` : `${Math.round(row.minutes / 60)}h`),
  },
]

export default function DataTableDemo() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(["s2"]))
  return (
    <div className="flex w-full max-w-2xl flex-col gap-2">
      <DataTable
        label="Sessions"
        columns={COLUMNS}
        rows={SESSIONS}
        rowId={(row) => row.id}
        selectLabel={(row) => `Select ${row.title}`}
        selected={selected}
        onSelect={setSelected}
      />
      <p aria-live="polite" className="m-0 px-3 text-meta text-subtle-foreground">
        {selected.size} of {SESSIONS.length} selected
      </p>
    </div>
  )
}
