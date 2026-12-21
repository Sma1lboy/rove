import { compareFileEntries } from "@sma1lboy/rove-core/lib/pure/file-order.ts"
import type { StatusEntry } from "@sma1lboy/rove-core/worktree/git-status.ts"
import type { Row } from "./rows"

type DirNode = {
  path: string
  dirs: Map<string, DirNode>
  leaves: StatusEntry[]
}

function newNode(path: string): DirNode {
  return { path, dirs: new Map(), leaves: [] }
}

function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, "")
  return trimmed.slice(trimmed.lastIndexOf("/") + 1)
}

function buildDirTree(entries: readonly StatusEntry[]): DirNode {
  const root = newNode("")
  for (const e of entries) {
    const segs = e.path.replace(/\/+$/, "").split("/")
    let cur = root
    for (const seg of segs.slice(0, -1)) {
      let next = cur.dirs.get(seg)
      if (!next) {
        next = newNode(cur.path ? `${cur.path}/${seg}` : seg)
        cur.dirs.set(seg, next)
      }
      cur = next
    }
    cur.leaves.push(e)
  }
  return root
}

export function statusTreeRows(
  entries: readonly StatusEntry[],
  folded: ReadonlySet<string>,
  expandedUntracked: ReadonlySet<string>,
): Row[] {
  const out: Row[] = []
  emit(buildDirTree(entries), 0, folded, expandedUntracked, out)
  return out
}

function emit(
  node: DirNode,
  depth: number,
  folded: ReadonlySet<string>,
  expandedUntracked: ReadonlySet<string>,
  out: Row[],
): void {
  const dirs = [...node.dirs.entries()].sort(([a], [b]) =>
    compareFileEntries({ name: a, dir: true }, { name: b, dir: true }),
  )
  for (const [seg, start] of dirs) {
    let dir = start
    let name = seg
    while (dir.leaves.length === 0 && dir.dirs.size === 1) {
      const [[childSeg, child]] = [...dir.dirs.entries()] as [[string, DirNode]]
      name = `${name}/${childSeg}`
      dir = child
    }
    const expanded = !folded.has(dir.path)
    out.push({ kind: "dir", path: dir.path, name, depth, expanded, hasChildren: true })
    if (expanded) emit(dir, depth + 1, folded, expandedUntracked, out)
  }
  const leaves = [...node.leaves].sort((a, b) =>
    compareFileEntries(
      { name: baseName(a.path), dir: a.children != null },
      { name: baseName(b.path), dir: b.children != null },
    ),
  )
  for (const e of leaves) {
    const fields = { kind: "status", path: e.path, status: e.status, added: e.added, deleted: e.deleted } as const
    if (e.children == null) {
      out.push({ ...fields, depth, name: baseName(e.path) })
      continue
    }
    const isOpen = expandedUntracked.has(e.path)
    out.push({ ...fields, depth, name: `${baseName(e.path)}/`, fileCount: e.children.length, expanded: isOpen })
    if (!isOpen) continue
    for (const c of e.children) {
      const name = c.path.startsWith(e.path) ? c.path.slice(e.path.length) : baseName(c.path)
      out.push({
        kind: "status",
        path: c.path,
        status: c.status,
        added: c.added,
        deleted: c.deleted,
        child: true,
        depth: depth + 1,
        name,
      })
    }
  }
}
