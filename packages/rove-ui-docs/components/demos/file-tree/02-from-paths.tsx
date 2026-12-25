import { FileTree, treeFromPaths } from "@sma1lboy/rove-ui/ai/file-tree.tsx"

const NODES = treeFromPaths([
  { path: "packages/web/src/ui/chat/composer.tsx", status: "modified" },
  { path: "packages/web/src/ui/chat/transcript.tsx", status: "modified" },
  { path: "packages/web/src/ui/chat/jump-to-latest.tsx", status: "added" },
  { path: "packages/web/test/chat.test.ts", status: "added" },
  { path: "docs/adr/0042-a-very-long-decision-record-name-that-does-not-fit-on-one-line.md", status: "added" },
  { path: "CHANGELOG.md", status: "modified" },
])

export default function FileTreeFromPaths() {
  return (
    <div className="w-full max-w-xs">
      <FileTree label="Changed files" nodes={NODES} />
    </div>
  )
}
