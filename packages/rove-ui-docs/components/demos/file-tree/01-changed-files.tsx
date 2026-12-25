import { type FileNode, FileTree } from "@sma1lboy/rove-ui/ai/file-tree.tsx"

const NODES: FileNode[] = [
  {
    name: "src",
    children: [
      {
        name: "billing",
        children: [
          { name: "refund.test.ts", status: "added", note: "+15" },
          { name: "refund.ts", status: "modified", note: "+5 −2" },
          { name: "types.ts", status: "modified", note: "+6 −1" },
          { name: "legacy-refund.ts", status: "deleted", note: "−48" },
        ],
      },
      { name: "db", children: [{ name: "schema.ts" }] },
      { name: "money.ts", status: "renamed" },
    ],
  },
  { name: "package.json" },
]

export default function FileTreeChangedFiles() {
  return (
    <div className="w-full max-w-xs">
      <FileTree label="Changed files" nodes={NODES} defaultSelected="src/billing/refund.ts" />
    </div>
  )
}
