import { charWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { reconcileStableRows } from "@sma1lboy/rove-core/lib/pure/display/stable-rows.ts"
import { truncateStartCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import type { FileStatus, StatusEntry } from "@sma1lboy/rove-core/worktree/git-status.ts"
import type { TreeNode } from "./tree"

export type Row =
  | {
      kind: "file"
      path: string
      name: string
      depth: number
      textMatch?: boolean
    }
  | { kind: "dir"; path: string; name: string; depth: number; expanded: boolean; hasChildren: boolean }
  | {
      kind: "status"
      path: string
      status: FileStatus
      added: number | null | undefined
      deleted: number | null | undefined
      fileCount?: number
      expanded?: boolean
      child?: boolean
      depth?: number
      name?: string
    }

export function flattenTree(node: TreeNode, expanded: ReadonlySet<string>, depth: number, out: Row[]): void {
  for (const child of node.children) {
    if (child.isDir) {
      const isOpen = expanded.has(child.path)
      out.push({
        kind: "dir",
        path: child.path,
        name: child.name,
        depth,
        expanded: isOpen,
        hasChildren: child.children.length > 0,
      })
      if (isOpen) flattenTree(child, expanded, depth + 1, out)
    } else {
      out.push({ kind: "file", path: child.path, name: child.name, depth })
    }
  }
}

export function truncatePathTail(path: string, maxCells: number): string {
  return truncateStartCells(path, maxCells, charWidth)
}

const NO_EXPANSION: ReadonlySet<string> = new Set()

export function statusRows(entries: readonly StatusEntry[], expanded: ReadonlySet<string> = NO_EXPANSION): Row[] {
  const out: Row[] = []
  for (const e of entries) {
    if (e.children == null) {
      out.push({ kind: "status", path: e.path, status: e.status, added: e.added, deleted: e.deleted })
      continue
    }
    const isOpen = expanded.has(e.path)
    out.push({
      kind: "status",
      path: e.path,
      status: e.status,
      added: e.added,
      deleted: e.deleted,
      fileCount: e.children.length,
      expanded: isOpen,
    })
    if (isOpen) {
      for (const c of e.children) {
        out.push({ kind: "status", path: c.path, status: c.status, added: c.added, deleted: c.deleted, child: true })
      }
    }
  }
  return out
}

function rowKey(row: Row): string {
  return `${row.kind}\u0000${row.path}`
}

function rowEquals(a: Row, b: Row): boolean {
  if (a.kind !== b.kind || a.path !== b.path) return false
  switch (a.kind) {
    case "file": {
      const o = b as Extract<Row, { kind: "file" }>
      return a.name === o.name && a.depth === o.depth && a.textMatch === o.textMatch
    }
    case "dir": {
      const o = b as Extract<Row, { kind: "dir" }>
      return a.name === o.name && a.depth === o.depth && a.expanded === o.expanded && a.hasChildren === o.hasChildren
    }
    case "status": {
      const o = b as Extract<Row, { kind: "status" }>
      return (
        a.status === o.status &&
        a.added === o.added &&
        a.deleted === o.deleted &&
        a.fileCount === o.fileCount &&
        a.expanded === o.expanded &&
        a.child === o.child &&
        a.depth === o.depth &&
        a.name === o.name
      )
    }
  }
}

export function reconcileRows(prev: readonly Row[], next: readonly Row[]): readonly Row[] {
  return reconcileStableRows(prev, next, rowKey, rowEquals)
}

export function sameFileList(a: string[] | null, b: string[] | null): boolean {
  if (a === b) return true
  if (a == null || b == null) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function sameStatusEntries(a: StatusEntry[] | null, b: StatusEntry[] | null): boolean {
  if (a === b) return true
  if (a == null || b == null) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as StatusEntry
    const y = b[i] as StatusEntry
    if (x.path !== y.path || x.status !== y.status || x.added !== y.added || x.deleted !== y.deleted) return false
    const xc = x.children
    const yc = y.children
    if ((xc == null) !== (yc == null)) return false
    if (xc && yc) {
      if (xc.length !== yc.length) return false
      for (let j = 0; j < xc.length; j++) {
        const cx = xc[j] as StatusEntry
        const cy = yc[j] as StatusEntry
        if (cx.path !== cy.path || cx.status !== cy.status || cx.added !== cy.added || cx.deleted !== cy.deleted)
          return false
      }
    }
  }
  return true
}
