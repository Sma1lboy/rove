import { Badge } from "@sma1lboy/rove-ui/display/badge.tsx"
import { type Column, DataTable } from "@sma1lboy/rove-ui/display/data-table.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Pagination } from "@sma1lboy/rove-ui/display/pagination.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useState } from "react"

interface Branch {
  name: string
  state: "Open" | "Merged" | "Stale"
  ahead: number
}

const STATES = ["Open", "Merged", "Stale"] as const
const WORDS = ["cold-start", "login-redirect", "refund-rounding", "theme-flash", "sidebar-drag", "retry-push"] as const
const BRANCHES: Branch[] = Array.from({ length: 23 }, (_, i) => ({
  name: `${i % 3 === 0 ? "perf" : i % 3 === 1 ? "fix" : "feat"}/${WORDS[i % WORDS.length]}-${i + 1}`,
  state: STATES[i % STATES.length] ?? "Open",
  ahead: (i * 7) % 19,
}))
const TONE = { Open: "info", Merged: "success", Stale: "muted" } as const
const COLUMNS: Column<Branch>[] = [
  {
    id: "name",
    header: "Branch",
    sort: (a, b) => a.name.localeCompare(b.name),
    cell: (row) => <span className="font-mono text-meta">{row.name}</span>,
  },
  { id: "state", header: "State", cell: (row) => <Badge tone={TONE[row.state]}>{row.state}</Badge> },
  { id: "ahead", header: "Ahead", end: true, sort: (a, b) => a.ahead - b.ahead, cell: (row) => row.ahead },
]
const PER_PAGE = 5

export default function DataTableSearchDemo() {
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const found = BRANCHES.filter((row) => row.name.includes(query.trim().toLowerCase()))
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE))
  const at = Math.min(page, pages)
  return (
    <div className="flex w-full max-w-lg flex-col gap-2">
      <ToolbarSearch
        label="Find a branch"
        placeholder="Find a branch"
        className="w-56 max-w-full w-narrow:w-full"
        value={query}
        onChange={(next) => {
          setQuery(next)
          setPage(1)
        }}
      />
      <DataTable
        label="Branches"
        dense
        columns={COLUMNS}
        rows={found.slice((at - 1) * PER_PAGE, at * PER_PAGE)}
        rowId={(row) => row.name}
        empty={
          <EmptyState icon={<Icon name="search" />} title={`No branch matches “${query.trim()}”`}>
            Try a shorter name.
          </EmptyState>
        }
      />
      <div className="flex min-h-8 items-center justify-between gap-3 px-3">
        <p aria-live="polite" className="m-0 text-meta text-subtle-foreground tabular-nums">
          {found.length} {found.length === 1 ? "branch" : "branches"}
        </p>
        {pages > 1 && <Pagination page={at} pages={pages} onPage={setPage} />}
      </div>
    </div>
  )
}
