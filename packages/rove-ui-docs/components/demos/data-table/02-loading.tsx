import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DataTable } from "@sma1lboy/rove-ui/display/data-table.tsx"
import { useState } from "react"

const ROWS = [
  { name: "main", ahead: 0, behind: 0 },
  { name: "perf/cold-start", ahead: 3, behind: 0 },
  { name: "fix/login-redirect", ahead: 1, behind: 12 },
]

export default function DataTableLoadingDemo() {
  const [loading, setLoading] = useState(true)
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <DataTable
        label="Branches"
        loading={loading}
        columns={[
          { id: "name", header: "Branch", cell: (row) => <span className="font-mono text-meta">{row.name}</span> },
          { id: "ahead", header: "Ahead", end: true, cell: (row) => row.ahead },
          { id: "behind", header: "Behind", end: true, cell: (row) => row.behind },
        ]}
        rows={ROWS}
        rowId={(row) => row.name}
      />
      <Button className="self-start" onClick={() => setLoading(!loading)}>
        {loading ? "Finish loading" : "Load again"}
      </Button>
    </div>
  )
}
