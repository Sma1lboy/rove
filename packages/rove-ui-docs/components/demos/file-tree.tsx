import { type FileNode, FileTree } from "@sma1lboy/rove-ui/ai/file-tree.tsx"
import { useState } from "react"

const NODES: FileNode[] = [
  {
    name: "src",
    children: [
      {
        name: "billing",
        children: [
          { name: "format-money.ts" },
          { name: "refund.test.ts" },
          { name: "refund.ts" },
          { name: "types.ts" },
        ],
      },
      { name: "db", children: [{ name: "index.ts" }, { name: "schema.ts" }] },
      { name: "index.ts" },
      { name: "stripe.ts" },
    ],
  },
  { name: "bun.lock" },
  { name: "package.json" },
  { name: "README.md" },
  { name: "tsconfig.json" },
]

export default function FileTreeDemo() {
  const [selected, setSelected] = useState("src/billing/refund.ts")
  return (
    <div className="w-full max-w-xs">
      <FileTree
        label="Project files"
        nodes={NODES}
        selected={selected}
        onSelect={setSelected}
        defaultExpanded={["src", "src/billing"]}
      />
    </div>
  )
}
