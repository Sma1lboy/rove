/** Changes tab tree view: rows built from git status entries, and `h` inside it. */

import type { StatusEntry } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { describe, expect, test } from "vitest"
import { collapseOrParentAction } from "../../src/tui/panes/filetree/pane-core.ts"
import { statusTreeRows } from "../../src/tui/panes/filetree/status-tree.ts"

const entries: StatusEntry[] = [
  { path: "README.md", status: "M", added: 1, deleted: 0 },
  { path: "src/tui/panes/a.ts", status: "M", added: 3, deleted: 1 },
  { path: "src/tui/panes/b.ts", status: "A", added: 9, deleted: 0 },
  { path: "src/main.ts", status: "D", added: 0, deleted: 4 },
  {
    path: "assets/",
    status: "?",
    added: null,
    deleted: null,
    children: [{ path: "assets/img/logo.png", status: "?", added: null, deleted: null }],
  },
]

const none = new Set<string>()

describe("statusTreeRows", () => {
  test("groups changes under open folders, joins single-folder chains, folders before files", () => {
    expect(statusTreeRows(entries, none, none)).toEqual([
      { kind: "dir", path: "src", name: "src", depth: 0, expanded: true, hasChildren: true },
      { kind: "dir", path: "src/tui/panes", name: "tui/panes", depth: 1, expanded: true, hasChildren: true },
      { kind: "status", path: "src/tui/panes/a.ts", status: "M", added: 3, deleted: 1, depth: 2, name: "a.ts" },
      { kind: "status", path: "src/tui/panes/b.ts", status: "A", added: 9, deleted: 0, depth: 2, name: "b.ts" },
      { kind: "status", path: "src/main.ts", status: "D", added: 0, deleted: 4, depth: 1, name: "main.ts" },
      {
        kind: "status",
        path: "assets/",
        status: "?",
        added: null,
        deleted: null,
        depth: 0,
        name: "assets/",
        fileCount: 1,
        expanded: false,
      },
      { kind: "status", path: "README.md", status: "M", added: 1, deleted: 0, depth: 0, name: "README.md" },
    ])
  })

  test("a folded folder hides its changes; an opened untracked dir lists its files one level in", () => {
    const rows = statusTreeRows(entries, new Set(["src"]), new Set(["assets/"]))
    expect(rows.map((r) => [r.path, r.depth, r.name])).toEqual([
      ["src", 0, "src"],
      ["assets/", 0, "assets/"],
      ["assets/img/logo.png", 1, "img/logo.png"],
      ["README.md", 0, "README.md"],
    ])
  })

  test("`h` on a change jumps to its folder, and on a top-level change does nothing", () => {
    const rows = statusTreeRows(entries, none, none)
    expect(collapseOrParentAction(rows, 3)).toEqual({ type: "cursor", index: 1 })
    expect(collapseOrParentAction(rows, 4)).toEqual({ type: "cursor", index: 0 })
    expect(collapseOrParentAction(rows, 1)).toEqual({ type: "collapse", path: "src/tui/panes" })
    expect(collapseOrParentAction(rows, 6)).toBeNull()
  })
})
