import { Card } from "@sma1lboy/rove-ui/display/card.tsx"
import { Table, TableCell, TableHeader, TableRow } from "@sma1lboy/rove-ui/display/table.tsx"

const FILES = Array.from({ length: 14 }, (_, i) => ({
  path: `src/display/part-${String(i + 1).padStart(2, "0")}.tsx`,
  added: (i * 37) % 90,
  removed: (i * 13) % 40,
}))

export default function TableStickyDemo() {
  return (
    <div className="w-full max-w-md rounded-overlay bg-canvas p-4 w-narrow:p-2">
      <Card pad="sm">
        <Table label="Changed files" sticky className="max-h-56">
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
      </Card>
    </div>
  )
}
