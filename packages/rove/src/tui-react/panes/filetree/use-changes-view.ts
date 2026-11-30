/** Changes tab view state: flat list ⇄ folder tree, and the tree's folded folders. */

import type { StatusEntry } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { useCallback, useEffect, useState } from "react"
import { toggleDir } from "../../../tui/panes/filetree/pane-core"
import { type Row, statusRows } from "../../../tui/panes/filetree/rows"
import { statusTreeRows } from "../../../tui/panes/filetree/status-tree"

export type ChangesView = {
  /** Drawn as a folder tree; kept across task switches like `.`. */
  readonly tree: boolean
  /** Folders the user folded; folders start open so their changes show. */
  readonly folded: ReadonlySet<string>
  readonly toggleTree: () => void
  /** `fold` true folds the folder, false opens it. Stable identity. */
  readonly setFold: (path: string, fold: boolean) => void
  /** Stable identity, for the memoized rows' shared click handler. */
  readonly toggleFold: (path: string) => void
}

export function useChangesView(worktreePath: string | null): ChangesView {
  const [tree, setTree] = useState(false)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  useEffect(() => {
    void worktreePath
    setFolded(new Set())
  }, [worktreePath])
  const toggleTree = useCallback(() => setTree((v) => !v), [])
  const setFold = useCallback(
    (path: string, fold: boolean) => setFolded((prev) => (prev.has(path) === fold ? prev : toggleDir(prev, path))),
    [],
  )
  const toggleFold = useCallback((path: string) => setFolded((prev) => toggleDir(prev, path)), [])
  return { tree, folded, toggleTree, setFold, toggleFold }
}

/** The Changes tab's rows; untracked-dir rows open from `expandedUntracked` in both views. */
export function changesRows(
  tree: boolean,
  folded: ReadonlySet<string>,
  changes: readonly StatusEntry[],
  expandedUntracked: ReadonlySet<string>,
): Row[] {
  return tree ? statusTreeRows(changes, folded, expandedUntracked) : statusRows(changes, expandedUntracked)
}
