import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"

const PORTS = [
  { name: "web", port: 5173, pid: 48211 },
  { name: "bridge", port: 7890, pid: 48302 },
  { name: "daemon", port: 7979, pid: 47120 },
  { name: "docs", port: 3017, pid: 51877 },
  { name: "harness", port: 5183, pid: 52004 },
] as const

export default function TableDenseDemo() {
  return (
    <Table label="Ports in use" dense className="max-w-xs">
      <thead>
        <tr>
          <TableHeader>Service</TableHeader>
          <TableHeader end>Port</TableHeader>
          <TableHeader end>Process</TableHeader>
        </tr>
      </thead>
      <tbody>
        {PORTS.map((row) => (
          <TableRow key={row.name}>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell end className="font-mono text-meta">
              {row.port}
            </TableCell>
            <TableCell end className="font-mono text-meta text-muted-foreground">
              {row.pid}
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  )
}
