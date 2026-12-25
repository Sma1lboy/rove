import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"

const ROWS = [
  { name: "Claude Code", version: "2.4.1", state: "Signed in" },
  { name: "Codex", version: "0.92.0", state: "Needs a login" },
] as const

export default function TableStackDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <Table label="Engines" stack>
        <thead>
          <tr>
            <TableHeader>Engine</TableHeader>
            <TableHeader>Version</TableHeader>
            <TableHeader>State</TableHeader>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <TableRow key={row.name}>
              <TableCell label="Engine" lead className="font-medium">
                {row.name}
              </TableCell>
              <TableCell label="Version" className="font-mono text-meta">
                {row.version}
              </TableCell>
              <TableCell label="State">{row.state}</TableCell>
            </TableRow>
          ))}
        </tbody>
      </Table>
      <p className="m-0 text-meta text-subtle-foreground">Under 560px wide, each row turns into a card.</p>
    </div>
  )
}
