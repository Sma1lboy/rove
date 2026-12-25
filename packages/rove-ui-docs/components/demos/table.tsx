import { Chip } from "@sma1lboy/rove-ui/chip.tsx"
import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"

const ROWS = [
  { branch: "perf/cold-start", state: "Merged", tone: "success", files: 3, when: "2m" },
  { branch: "fix/login-redirect", state: "2 behind", tone: "warning", files: 11, when: "1h" },
  { branch: "feat/refund-rounding", state: "Open", tone: "info", files: 6, when: "3h" },
] as const

export default function TableDemo() {
  return (
    <Table label="Branches" className="max-w-md">
      <thead>
        <tr>
          <TableHeader>Branch</TableHeader>
          <TableHeader>State</TableHeader>
          <TableHeader end>Files</TableHeader>
          <TableHeader end>Updated</TableHeader>
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row) => (
          <TableRow key={row.branch}>
            <TableCell className="max-w-48 truncate w-narrow:max-w-36 font-mono text-meta">{row.branch}</TableCell>
            <TableCell>
              <Chip tone={row.tone}>{row.state}</Chip>
            </TableCell>
            <TableCell end>{row.files}</TableCell>
            <TableCell end className="text-muted-foreground">
              {row.when}
            </TableCell>
          </TableRow>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <TableCell colSpan={2}>3 branches</TableCell>
          <TableCell end>20</TableCell>
          <TableCell />
        </tr>
      </tfoot>
    </Table>
  )
}
