import { compareFileEntries } from "@sma1lboy/rove-core/lib/pure/file-order.ts"

export interface TreeRow {
  readonly path: string
  readonly name: string
  readonly depth: number
  readonly dir: boolean
  readonly open: boolean
}

export interface FileTreeNode {
  readonly name: string
  readonly dir: boolean
  readonly children: readonly FileTreeNode[]
}

interface BuildNode {
  readonly children: Map<string, BuildNode>
  file: boolean
}

function freezeNode(name: string, node: BuildNode): FileTreeNode {
  const dir = node.children.size > 0 && !node.file
  const sorted = [...node.children]
    .sort(([a, x], [b, y]) =>
      compareFileEntries(
        { name: a, dir: x.children.size > 0 && !x.file },
        { name: b, dir: y.children.size > 0 && !y.file },
      ),
    )
    .map(([childName, child]) => freezeNode(childName, child))
  return { name, dir, children: sorted }
}

export function buildFileTree(files: readonly string[]): FileTreeNode {
  const root: BuildNode = { children: new Map(), file: false }
  for (const file of files) {
    let node = root
    for (const part of file.split("/")) {
      let next = node.children.get(part)
      if (!next) {
        next = { children: new Map(), file: false }
        node.children.set(part, next)
      }
      node = next
    }
    node.file = true
  }
  return freezeNode("", root)
}

export function flattenFileTree(root: FileTreeNode, expanded: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (node: FileTreeNode, prefix: string, depth: number) => {
    for (const child of node.children) {
      const path = child.dir ? `${prefix}${child.name}/` : `${prefix}${child.name}`
      const open = child.dir && expanded.has(path)
      rows.push({ path, name: child.name, depth, dir: child.dir, open })
      if (open) walk(child, path, depth + 1)
    }
  }
  walk(root, "", 0)
  return rows
}

export function visibleTree(files: readonly string[], expanded: ReadonlySet<string>): TreeRow[] {
  return flattenFileTree(buildFileTree(files), expanded)
}
