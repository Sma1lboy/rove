import * as os from "node:os"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import {
  expandHome,
  filterSubdirs,
  isExistingDir,
  isGitDir,
  joinDrill,
  joinPicked,
  listSubdirs,
  parentDir,
  pathLeaf,
  stripTrailingSlash,
} from "@sma1lboy/rove-core/lib/path-helpers.ts"
import { normalizePastedPath } from "@sma1lboy/rove-core/lib/path-helpers.ts"
import { pathSyntax, samePath } from "@sma1lboy/rove-daemon/path-identity"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  BROWSE_BACK_ROW,
  BROWSE_SELECT_HERE_ROW,
  BROWSE_UP_ROW,
  NO_FOLDER,
  OPEN_FOLDER_ROW,
  buildSavedPicker,
  duplicateBasenames,
  initialBrowseDir,
} from "../../../tui/component/new-task-dialog/folder-picker"
import {
  type PickerWindow,
  clampCursor,
  computeRepoOptions,
  isRepoPathInput,
  stripNewlines,
  windowAround,
} from "../../../tui/component/new-task-dialog/state"
import { useDerivedDir } from "./use-derived-dir"

export { BROWSE_BACK_ROW, BROWSE_SELECT_HERE_ROW, BROWSE_UP_ROW, NO_FOLDER, OPEN_FOLDER_ROW }

export type FolderPickerMode = "saved" | "path-browse" | "folder-browse"

export type RepoFieldOpts = {
  defaultRepo: string
  savedRepos: readonly string[]
  pickerRows: number
  focused: boolean
  onChanged: () => void
  onAnswered: (repo: string) => void
}

function indexOfSelected(selected: string, items: readonly string[]): number {
  if (!selected) return Math.max(0, items.indexOf(NO_FOLDER))
  const found = items.findIndex((item) => item !== NO_FOLDER && item !== OPEN_FOLDER_ROW && samePath(item, selected))
  return found >= 0 ? found : 0
}

function browseCursorFor(dir: string, highlightLeaf?: string): number {
  const hasParent = parentDir(dir) !== dir
  const subdirs = filterSubdirs(listSubdirs(dir), "")
  const offset = hasParent ? 1 : 0
  if (highlightLeaf) {
    const idx = subdirs.findIndex((name) => name === highlightLeaf)
    if (idx >= 0) return offset + idx
  }
  return subdirs.length > 0 ? offset : 0
}

export function useRepoField(opts: RepoFieldOpts) {
  const [selectedRepo, setSelectedRepo] = useState(() => opts.defaultRepo.trim())
  const [addedRepos, setAddedRepos] = useState<readonly string[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const searchQueryRef = useRef("")
  const cursorMovedRef = useRef(false)
  const [browsingDir, setBrowsingDir] = useState<string | null>(null)
  const [repoPicked, setRepoPicked] = useState(false)

  const repoOptions = useMemo(
    () => computeRepoOptions(opts.defaultRepo, [...addedRepos, ...opts.savedRepos]),
    [opts.defaultRepo, addedRepos, opts.savedRepos],
  )
  const duplicateNames = useMemo(() => duplicateBasenames(repoOptions), [repoOptions])

  const trimmedQuery = searchQuery.trim()
  const mode: FolderPickerMode =
    browsingDir !== null ? "folder-browse" : isRepoPathInput(trimmedQuery) ? "path-browse" : "saved"

  const saved = useMemo(
    () =>
      buildSavedPicker({
        noFolderLabel: t("newTask.noFolder"),
        repoOptions,
        query: mode === "saved" ? searchQuery : "",
      }),
    [repoOptions, mode, searchQuery],
  )

  const [repoCursor, setRepoCursor] = useState(() => indexOfSelected(opts.defaultRepo.trim(), saved.items))

  const wasFocused = useRef(opts.focused)
  useEffect(() => {
    if (opts.focused && !wasFocused.current) {
      searchQueryRef.current = ""
      setSearchQuery("")
      setBrowsingDir(null)
      setRepoPicked(false)
      const fresh = buildSavedPicker({
        noFolderLabel: t("newTask.noFolder"),
        repoOptions,
        query: "",
      })
      setRepoCursor(indexOfSelected(selectedRepo, fresh.items))
    }
    wasFocused.current = opts.focused
  }, [opts.focused, repoOptions, selectedRepo])

  const dirInput =
    mode === "folder-browse"
      ? isRepoPathInput(trimmedQuery)
        ? trimmedQuery
        : `${browsingDir}${searchQuery}`
      : mode === "path-browse"
        ? searchQuery
        : ""
  const { split: subdirSplit, filtered: subdirFiltered } = useDerivedDir(dirInput)
  const browseDirBase = mode === "folder-browse" ? subdirSplit.base || browsingDir || "" : subdirSplit.base
  const browseHasParent =
    mode === "folder-browse" && !trimmedQuery && browseDirBase !== "" && parentDir(browseDirBase) !== browseDirBase

  const gitDirs = useMemo(() => {
    const out = new Set<string>()
    if (mode === "saved" || !browseDirBase) return out
    for (const name of subdirFiltered) {
      if (isGitDir(`${browseDirBase}${name}`)) out.add(name)
    }
    return out
  }, [mode, browseDirBase, subdirFiltered])

  const browseMiddle = useMemo(
    () => (mode === "folder-browse" ? [...(browseHasParent ? [BROWSE_UP_ROW] : []), ...subdirFiltered] : []),
    [mode, browseHasParent, subdirFiltered],
  )
  const browseItems = useMemo(
    () => (mode === "folder-browse" ? [...browseMiddle, BROWSE_SELECT_HERE_ROW, BROWSE_BACK_ROW] : []),
    [mode, browseMiddle],
  )

  const activeList = mode === "folder-browse" ? browseItems : mode === "path-browse" ? subdirFiltered : saved.items
  const listCap = Math.max(2, opts.pickerRows - 2)

  const recentOffset = saved.showNoFolder ? 1 : 0
  const recentCursor = clampCursor(repoCursor - recentOffset, saved.recent.length)
  const recentWindow: PickerWindow = windowAround(saved.recent, recentCursor, listCap)
  const browseCursor = clampCursor(repoCursor, browseMiddle.length)
  const browseWindow: PickerWindow = windowAround(browseMiddle, browseCursor, listCap)
  const pathBrowseWindow: PickerWindow = windowAround(subdirFiltered, repoCursor, listCap)

  const expandedRepo = selectedRepo ? stripTrailingSlash(expandHome(selectedRepo)) : ""

  function commitSelection(nextPath: string, advance: boolean): void {
    const clean = nextPath === NO_FOLDER ? NO_FOLDER : stripTrailingSlash(expandHome(nextPath.trim()))
    if (clean && !repoOptions.some((r) => samePath(r, clean))) {
      setAddedRepos((prev) => (prev.some((r) => samePath(r, clean)) ? prev : [clean, ...prev]))
    }
    setSelectedRepo(clean)
    searchQueryRef.current = ""
    setSearchQuery("")
    setBrowsingDir(null)
    setRepoPicked(true)
    opts.onChanged()
    if (advance) opts.onAnswered(clean)
  }

  function enterBrowseDir(dir: string, highlightLeaf?: string): void {
    setBrowsingDir(dir)
    searchQueryRef.current = ""
    setSearchQuery("")
    setRepoPicked(false)
    setRepoCursor(browseCursorFor(dir, highlightLeaf))
  }

  function openFolderBrowser(): void {
    const start = initialBrowseDir(selectedRepo, opts.defaultRepo, os.homedir())
    const seed = selectedRepo.trim() || opts.defaultRepo.trim()
    enterBrowseDir(start, seed ? pathLeaf(stripTrailingSlash(seed)) : undefined)
  }

  function stepUpBrowse(): boolean {
    if (mode !== "folder-browse" || !browseDirBase) return false
    const up = parentDir(browseDirBase)
    if (up === browseDirBase) return false
    const leftLeaf = pathLeaf(stripTrailingSlash(browseDirBase))
    enterBrowseDir(up, leftLeaf || undefined)
    return true
  }

  function stepIntoBrowse(): boolean {
    if (mode !== "folder-browse") return false
    const picked = browseItems[repoCursor]
    if (!picked || picked === BROWSE_SELECT_HERE_ROW || picked === BROWSE_BACK_ROW) return false
    if (picked === BROWSE_UP_ROW) return stepUpBrowse()
    const sep = pathSyntax(browseDirBase).sep
    enterBrowseDir(`${browseDirBase}${picked}${sep}`)
    return true
  }

  function exitBrowse(): boolean {
    if (browsingDir === null) return false
    setBrowsingDir(null)
    searchQueryRef.current = ""
    cursorMovedRef.current = false
    setSearchQuery("")
    const fresh = buildSavedPicker({
      noFolderLabel: t("newTask.noFolder"),
      repoOptions,
      query: "",
    })
    setRepoCursor(indexOfSelected(selectedRepo, fresh.items))
    return true
  }

  function setSearchText(v: string): void {
    const raw = stripNewlines(v)
    const normalized = normalizePastedPath(raw)
    const cleaned = isRepoPathInput(normalized) ? normalized : raw
    setRepoPicked(false)
    searchQueryRef.current = cleaned
    cursorMovedRef.current = false
    setSearchQuery(cleaned)
    setRepoCursor(0)
  }

  function completeRepo(): boolean {
    if (repoPicked) return false
    if (mode === "path-browse") {
      const picked = subdirFiltered[repoCursor]
      if (!picked) {
        if (trimmedQuery) commitSelection(trimmedQuery, false)
        return false
      }
      const next = joinDrill(searchQuery, subdirSplit.base, picked)
      if (next === searchQuery) return false
      setSearchQuery(next)
      setRepoCursor(0)
      return true
    }
    if (mode === "folder-browse") return stepIntoBrowse()
    if (!trimmedQuery) return false
    const picked = saved.items[repoCursor]
    if (picked === undefined || picked === OPEN_FOLDER_ROW) return false
    commitSelection(picked, false)
    return true
  }

  function activateIndex(absoluteIndex: number, fromEnter = false): void {
    if (
      fromEnter &&
      !cursorMovedRef.current &&
      (mode === "path-browse" || (mode === "folder-browse" && isRepoPathInput(trimmedQuery)))
    ) {
      const exactCandidate = stripTrailingSlash(expandHome(trimmedQuery))
      if (isExistingDir(exactCandidate)) {
        commitSelection(exactCandidate, true)
        return
      }
      const matched = subdirFiltered[absoluteIndex]
      if (matched) {
        commitSelection(joinPicked(trimmedQuery, subdirSplit.base, matched), true)
        return
      }
      commitSelection(trimmedQuery, true)
      return
    }
    if (mode === "path-browse") {
      const picked = subdirFiltered[absoluteIndex]
      if (picked) {
        commitSelection(joinPicked(searchQuery, subdirSplit.base, picked), true)
        return
      }
      if (trimmedQuery) {
        commitSelection(trimmedQuery, true)
      }
      return
    }
    if (mode === "folder-browse") {
      const picked = browseItems[absoluteIndex]
      if (picked === undefined) {
        if (isRepoPathInput(trimmedQuery)) commitSelection(trimmedQuery, true)
        return
      }
      if (picked === BROWSE_UP_ROW) {
        stepUpBrowse()
        return
      }
      if (picked === BROWSE_SELECT_HERE_ROW) {
        if (browseDirBase) commitSelection(browseDirBase, true)
        return
      }
      if (picked === BROWSE_BACK_ROW) {
        exitBrowse()
        return
      }
      commitSelection(`${browseDirBase}${picked}`, true)
      return
    }
    const picked = saved.items[absoluteIndex]
    if (picked === undefined) return
    if (picked === OPEN_FOLDER_ROW) {
      openFolderBrowser()
      return
    }
    commitSelection(picked, true)
  }

  function onRepoSubmit(): void {
    activateIndex(repoCursor, true)
  }

  function selectRepoAt(absoluteIndex: number): void {
    setRepoCursor(absoluteIndex)
    activateIndex(absoluteIndex, false)
  }

  function moveRepoCursor(delta: 1 | -1): void {
    if (activeList.length === 0) return
    cursorMovedRef.current = true
    setRepoCursor((c) => clampCursor(c + delta, activeList.length))
  }

  function reopenPicker(): void {
    setRepoPicked(false)
  }

  return {
    repo: selectedRepo,
    searchQuery,
    isSearchEmpty: () => searchQueryRef.current === "",
    browsingDir,
    browseDirBase,
    mode,
    repoOptions,
    duplicateNames,
    showNoFolder: saved.showNoFolder,
    recentOffset,
    recentWindow,
    browseWindow,
    browseMiddleLength: browseMiddle.length,
    pathBrowseWindow,
    gitDirs,
    activeList,
    repoCursor,
    repoPicked,
    expandedRepo,
    setSearchText,
    openFolderBrowser,
    stepUpBrowse,
    stepIntoBrowse,
    exitBrowse,
    completeRepo,
    onRepoSubmit,
    selectRepoAt,
    moveRepoCursor,
    reopenPicker,
  }
}
