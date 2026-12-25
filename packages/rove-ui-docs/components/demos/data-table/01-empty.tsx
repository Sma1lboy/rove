import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DataTable } from "@sma1lboy/rove-ui/display/data-table.tsx"
import { EmptyState } from "@sma1lboy/rove-ui/display/empty-state.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function DataTableEmptyDemo() {
  return (
    <DataTable
      label="Routines"
      className="max-w-lg"
      columns={[
        { id: "name", header: "Routine", cell: () => null },
        { id: "next", header: "Next run", cell: () => null },
        { id: "last", header: "Last result", cell: () => null },
      ]}
      rows={[]}
      rowId={() => ""}
      empty={
        <EmptyState icon={<Icon name="clock" />} title="No routines yet" actions={<Button>New routine</Button>}>
          A routine starts a session on a schedule.
        </EmptyState>
      }
    />
  )
}
