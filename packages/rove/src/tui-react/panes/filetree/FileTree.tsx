/** @jsxImportSource @opentui/react */

import { openExternally } from "@sma1lboy/rove-core/lib/node/process/open-path-external.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import {
  type GitScope,
  type StatusEntry,
  listFiles,
  resolveBase,
  statusFiles,
  statusFilesBranch,
} from "@sma1lboy/rove-core/worktree/git-status.ts"
import { readRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { remoteChanges, remoteFiles } from "../../../machines/remote-worktree.ts"
import { cachedFileList, rememberFileList } from "../../../tui/panes/filetree/file-list-cache"
import { type FileTreeTab, fileSearchBindings, fileTreeBindings } from "../../../tui/panes/filetree/keys-core"
import {
  type NavAction,
  collapseOrParentAction,
  computeStatWidths,
  expandOrDescendAction,
  fitStatColumns,
  toggleDir,
  watchWorktree,
} from "../../../tui/panes/filetree/pane-core"
import { type Row, flattenTree, reconcileRows, sameFileList, sameStatusEntries } from "../../../tui/panes/filetree/rows"
import { type TreeNode, buildTree, withoutDotEntries } from "../../../tui/panes/filetree/tree"
import { useBindings } from "../../lib/keymap"
import { useLatest } from "../../lib/use-latest"
import { useRowCursor } from "../../lib/use-row-cursor"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { FileTreeBodyView } from "./body-view"
import { FileTreeHeaderView } from "./header-view"
import { changesRows, useChangesView } from "./use-changes-view"
import { useFileSearch } from "./use-file-search"
import { usePausedOperation } from "./use-paused-operation"

export type FileTreeProps = {
  worktreePath: string | null
  prBaseRef?: string
  remote?: { readonly machine: string; readonly taskId: string }
  onOpenFile: (relPath: string) => void
  onOpenDiff?: (relPath: string, base?: string) => void
  onMention?: (relPath: string) => void
  focused?: boolean
  paneWidth?: number
}

export function FileTree(props: FileTreeProps) {
  const dims = useTerminalSize()

  const [tab, setTab] = useState<FileTreeTab>("all")
  const [scope, setScope] = useState<GitScope>("working")
  const [scopeManual, setScopeManual] = useState(false)
  const [base, setBase] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const [allFiles, setAllFiles] = useState<string[] | null>(null)
  const [changes, setChanges] = useState<StatusEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expandedDirs, setExpandedDirs] = useState<ReadonlySet<string>>(() => new Set())
  const [showDot, setShowDot] = useState(true)
  const changesView = useChangesView(props.worktreePath)
  const { tree: changesTree, folded: changesFolded } = changesView
  const keepCursorPath = useRef<string | null>(null)

  const pathRef = useLatest(props.worktreePath)
  const tabRef = useLatest(tab)
  const allFilesRef = useLatest(allFiles)
  const changesRef = useLatest(changes)
  const scopeRef = useLatest(scope)
  const baseRef = useLatest(base)
  const scopeManualRef = useLatest(scopeManual)
  const onOpenFileRef = useLatest(props.onOpenFile)
  const fetchSeq = useRef(0)
  const remoteRef = useLatest(props.remote)
  const search = useFileSearch({
    focused: props.focused ?? true,
    worktreePath: props.worktreePath,
    remote: props.remote != null,
    files: allFiles,
  })
  const searchExitRef = useLatest(search.exit)
  const pausedOperation = usePausedOperation(props.worktreePath, props.remote != null, `${refreshTick}:${tab}`)

  const tree = useMemo<TreeNode | null>(
    () => (allFiles == null ? null : buildTree(showDot ? allFiles : withoutDotEntries(allFiles))),
    [allFiles, showDot],
  )

  const prevRows = useRef<readonly Row[]>([])
  const rows = useMemo<readonly Row[]>(() => {
    const next: Row[] = []
    if (search.filtering) {
      next.push(...search.rows)
    } else if (tab === "all") {
      if (tree != null) flattenTree(tree, expandedDirs, 0, next)
    } else if (tab === "changes") {
      if (changes != null) next.push(...changesRows(changesTree, changesFolded, changes, expandedDirs))
    }
    const reconciled = reconcileRows(prevRows.current, next)
    prevRows.current = reconciled
    return reconciled
  }, [tab, tree, expandedDirs, changes, changesTree, changesFolded, search.filtering, search.rows])
  const [cursorIndex, setCursorIndex] = useRowCursor(
    rows,
    (row) => row.path,
    (list, index) => Math.min(Math.max(index, 0), list.length - 1),
  )

  const refetch = useCallback(
    async (currentTab: FileTreeTab, path: string | null, signal?: AbortSignal): Promise<void> => {
      const seq = ++fetchSeq.current
      if (path == null) {
        setAllFiles(null)
        setChanges(null)
        setError(null)
        return
      }
      setError(null)
      try {
        const remote = remoteRef.current
        if (currentTab === "all") {
          const files = remote ? await remoteFiles(remote.machine, remote.taskId) : await listFiles(path, signal)
          if (signal?.aborted || seq !== fetchSeq.current || pathRef.current !== path) return
          rememberFileList(cacheKey(path, remote), files)
          setAllFiles((prev) => (sameFileList(prev, files) ? prev : files))
        } else if (currentTab === "changes") {
          const wantBranch = scopeRef.current === "branch" && baseRef.current != null
          const entries = remote
            ? (await remoteChanges(remote.machine, remote.taskId, wantBranch ? "branch" : "working")).entries
            : wantBranch
              ? await statusFilesBranch(path, baseRef.current as string, signal)
              : await statusFiles(path, signal)
          if (signal?.aborted || seq !== fetchSeq.current || pathRef.current !== path) return
          if (!wantBranch && entries.length === 0 && !scopeManualRef.current && baseRef.current != null) {
            setScope("branch")
            return
          }
          setChanges((prev) => (sameStatusEntries(prev, entries) ? prev : entries))
        }
      } catch (err) {
        if (signal?.aborted) return
        const message = errorMessage(err)
        if (seq === fetchSeq.current && pathRef.current === path) setError(message)
      }
    },
    [],
  )

  useEffect(() => {
    const path = props.worktreePath
    setAllFiles(path != null && tabRef.current === "all" ? cachedFileList(cacheKey(path, remoteRef.current)) : null)
    setChanges(null)
    setError(null)
    setCursorIndex(0, null)
    setExpandedDirs(new Set<string>())
    setScope("working")
    setScopeManual(false)
    searchExitRef.current()
    const controller = new AbortController()
    void refetch(tabRef.current, props.worktreePath, controller.signal)
    return () => controller.abort()
  }, [props.worktreePath, refetch, setCursorIndex])

  useEffect(() => {
    const path = props.worktreePath
    if (path == null) {
      setBase(null)
      return
    }
    let disposed = false
    const controller = new AbortController()
    const remote = remoteRef.current
    void (
      remote
        ? remoteChanges(remote.machine, remote.taskId, "branch").then((r) => r.base)
        : resolveBase(path, props.prBaseRef, controller.signal)
    )
      .then((b) => {
        if (!disposed) setBase(b)
      })
      .catch(() => {
        if (!disposed) setBase(null)
      })
    return () => {
      disposed = true
      controller.abort()
    }
  }, [props.worktreePath, props.prBaseRef])

  // biome-ignore lint/correctness/useExhaustiveDependencies: reads tab/path via refs; runs on the scope/base transition, matching the other refetch effects' shape.
  useEffect(() => {
    if (tabRef.current !== "changes") return
    const path = pathRef.current
    if (path == null) return
    const controller = new AbortController()
    void refetch("changes", path, controller.signal)
    return () => controller.abort()
  }, [scope, base, refetch])

  useEffect(() => {
    const path = props.worktreePath
    if (path == null) return
    if (readRoveEnv("FILETREE_WATCH") === "0") return
    if (props.remote) return
    return watchWorktree(path, () => setRefreshTick((n) => n + 1))
  }, [props.worktreePath, props.remote])

  useEffect(() => {
    setCursorIndex(0)
    const path = pathRef.current
    if (path == null) return
    const controller = new AbortController()
    if (tab === "all") {
      if (allFilesRef.current == null) void refetch("all", path, controller.signal)
    } else if (tab === "changes") {
      if (changesRef.current == null) void refetch("changes", path, controller.signal)
    }
    return () => controller.abort()
  }, [tab, refetch, setCursorIndex])

  useEffect(() => {
    if (refreshTick === 0) return
    const path = pathRef.current
    if (path == null) return
    const controller = new AbortController()
    void refetch(tabRef.current, path, controller.signal)
    return () => controller.abort()
  }, [refreshTick, refetch])

  useEffect(() => {
    void search.query
    void search.active
    setCursorIndex(0)
  }, [search.query, search.active, setCursorIndex])

  useEffect(() => {
    void showDot
    void changesTree
    const keep = keepCursorPath.current
    if (keep == null) return
    keepCursorPath.current = null
    const index = rows.findIndex((r) => r.path === keep)
    setCursorIndex(index < 0 ? 0 : index)
  }, [showDot, changesTree, rows, setCursorIndex])

  const paneWidth = props.paneWidth ?? dims.width
  const { stats: statWidths, path: pathBudget } = useMemo(
    () => fitStatColumns(paneWidth, computeStatWidths(rows)),
    [paneWidth, rows],
  )

  function applyNav(action: NavAction | null): void {
    if (!action) return
    if (action.type === "cursor") setCursorIndex(action.index)
    else if (tab === "changes" && !action.path.endsWith("/"))
      changesView.setFold(action.path, action.type === "collapse")
    else if (action.type === "expand") setExpandedDirs((prev) => new Set(prev).add(action.path))
    else setExpandedDirs((prev) => toggleDir(prev, action.path))
  }

  const toggleFold = changesView.toggleFold
  const activateRow = useCallback(
    (row: Row): void => {
      if (row.kind === "dir" && tabRef.current === "changes") toggleFold(row.path)
      else if (row.kind === "dir" || row.path.endsWith("/")) setExpandedDirs((prev) => toggleDir(prev, row.path))
      else onOpenFileRef.current(row.path)
    },
    [toggleFold],
  )

  const toggleChangesView = (): void => {
    keepCursorPath.current = rows[cursorIndex]?.path ?? null
    changesView.toggleTree()
  }

  const handleRowActivate = useCallback(
    (row: Row, index: number): void => {
      setCursorIndex(index)
      activateRow(row)
    },
    [activateRow, setCursorIndex],
  )

  useBindings(() => ({
    enabled: (props.focused ?? true) && !search.active,
    bindings: fileTreeBindings({
      moveDown: () => {
        if (rows.length === 0) return
        setCursorIndex(Math.min(cursorIndex + 1, rows.length - 1))
      },
      moveUp: () => {
        if (rows.length === 0) return
        setCursorIndex(Math.max(cursorIndex - 1, 0))
      },
      setTab,
      currentTab: () => tab,
      openCurrent: () => {
        const row = rows[cursorIndex]
        if (row) activateRow(row)
      },
      mentionCurrent: () => {
        const row = rows[cursorIndex]
        if (!row || row.kind === "dir" || row.path.endsWith("/")) return
        props.onMention?.(row.path)
      },
      openExternal: () => {
        const row = rows[cursorIndex]
        if (!row || row.kind === "dir" || row.path.endsWith("/")) return
        if (!props.worktreePath) return
        openExternally(`${props.worktreePath}/${row.path}`)
      },
      refresh: () => {
        setRefreshTick((n) => n + 1)
      },
      toggleScope: () => {
        if (tab !== "changes") return
        if (base == null) return
        setScopeManual(true)
        setScope((s) => (s === "working" ? "branch" : "working"))
      },
      openDiff: () => {
        const row = rows[cursorIndex]
        if (!row) return
        const spec = row.kind === "dir" || row.path.endsWith("/") ? `${row.path.replace(/\/+$/, "")}/` : row.path
        props.onOpenDiff?.(spec, scope === "branch" && base != null ? base : undefined)
      },
      toggleChangesView: () => {
        if (tab === "changes") toggleChangesView()
      },
      toggleHidden: () => {
        if (tab !== "all") return
        keepCursorPath.current = rows[cursorIndex]?.path ?? null
        setShowDot((v) => !v)
      },
      openDiffAll: () => {
        props.onOpenDiff?.(".", scope === "branch" && base != null ? base : undefined)
      },
      openSearch: () => {
        const path = props.worktreePath
        const remote = props.remote
        if (allFiles == null && path != null) {
          void (remote ? remoteFiles(remote.machine, remote.taskId) : listFiles(path))
            .then((files) => {
              if (pathRef.current === path) setAllFiles((prev) => prev ?? files)
            })
            .catch(() => {})
        }
        search.enter()
      },
      expandOrDescend: () => applyNav(expandOrDescendAction(rows, cursorIndex)),
      collapseOrParent: () => applyNav(collapseOrParentAction(rows, cursorIndex)),
    }),
  }))

  useBindings(() => ({
    enabled: (props.focused ?? true) && search.active,
    bindings: fileSearchBindings({
      moveDown: () => {
        if (rows.length === 0) return
        setCursorIndex(Math.min(cursorIndex + 1, rows.length - 1))
      },
      moveUp: () => setCursorIndex(Math.max(cursorIndex - 1, 0)),
      openCurrent: () => {
        const row = rows[cursorIndex]
        search.exit()
        if (row) activateRow(row)
      },
      cancel: () => search.exit(),
    }),
  }))

  const loaded = search.filtering
    ? !search.textPending
    : (tab === "all" && allFiles != null) || (tab === "changes" && changes != null)
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={0} paddingRight={0}>
      <FileTreeHeaderView
        tab={tab}
        scope={scope}
        base={base}
        search={search.active ? search : undefined}
        resultCount={rows.length}
        onSelectTab={setTab}
        dotHidden={!showDot}
        pausedOperation={pausedOperation}
        changesTree={changesTree}
        onToggleChangesView={toggleChangesView}
        onDiffAll={
          props.onOpenDiff
            ? () => props.onOpenDiff?.(".", scope === "branch" && base != null ? base : undefined)
            : undefined
        }
      />

      <FileTreeBodyView
        rows={rows}
        cursorIndex={cursorIndex}
        statWidths={statWidths}
        pathBudget={pathBudget}
        onActivate={handleRowActivate}
        worktreePath={props.worktreePath}
        error={error}
        loaded={loaded}
        tab={tab}
        searching={search.filtering}
      />
    </box>
  )
}

function cacheKey(path: string, remote: { readonly machine: string } | undefined): string {
  return remote ? `${remote.machine}:${path}` : path
}
