import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"

const FILES = Array.from({ length: 14 }, (_, i) => ({
  path: `src/display/part-${String(i + 1).padStart(2, "0")}.tsx`,
  added: (i * 37) % 90,
  removed: (i * 13) % 40,
}))

export default function TableStickyDemo() {
  return (
    <Table label="Changed files" sticky className="max-h-56 max-w-md">
      <thead>
        <tr>
          <TableHeader>File</TableHeader>
          <TableHeader end>Added</TableHeader>
          <TableHeader end>Removed</TableHeader>
        </tr>
      </thead>
      <tbody>
        {FILES.map((file) => (
          <TableRow key={file.path}>
            <TableCell className="font-mono text-meta">{file.path}</TableCell>
            <TableCell end className={file.added ? "text-success" : "text-subtle-foreground"}>
              +{file.added}
            </TableCell>
            <TableCell end className={file.removed ? "text-destructive" : "text-subtle-foreground"}>
              −{file.removed}
            </TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  )
}
