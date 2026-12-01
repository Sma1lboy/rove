import { useEffect, useMemo, useState } from "react"
import type { Row } from "../../../tui/panes/filetree/rows"
import { grepFileText, matchFileNames, searchRows } from "../../../tui/panes/filetree/search"
import { type TreeSearch, useTreeSearch } from "../sidebar/use-tree-search"

const TEXT_SEARCH_DEBOUNCE_MS = 150

export interface FileSearch extends TreeSearch {
  readonly filtering: boolean
  readonly rows: readonly Row[]
  readonly textPending: boolean
}

export function useFileSearch(opts: {
  readonly focused: boolean
  readonly worktreePath: string | null
  readonly remote: boolean
  readonly files: readonly string[] | null
}): FileSearch {
  const search = useTreeSearch({ focused: opts.focused })
  const needle = search.active ? search.query.trim() : ""
  const [text, setText] = useState<{ readonly query: string; readonly paths: readonly string[] } | null>(null)

  useEffect(() => {
    setText(null)
    const path = opts.worktreePath
    if (needle.length === 0 || path == null || opts.remote) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      grepFileText(path, needle, controller.signal)
        .then((paths) => {
          if (!controller.signal.aborted) setText({ query: needle, paths })
        })
        .catch(() => {
          if (!controller.signal.aborted) setText({ query: needle, paths: [] })
        })
    }, TEXT_SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [needle, opts.worktreePath, opts.remote])

  const names = useMemo(
    () => (needle.length === 0 ? [] : matchFileNames(opts.files ?? [], needle)),
    [needle, opts.files],
  )
  const textPaths = text?.query === needle ? text.paths : null
  const rows = useMemo(() => searchRows(names, textPaths ?? []), [names, textPaths])

  return {
    ...search,
    filtering: needle.length > 0,
    rows,
    textPending: needle.length > 0 && !opts.remote && opts.worktreePath != null && textPaths == null,
  }
}
