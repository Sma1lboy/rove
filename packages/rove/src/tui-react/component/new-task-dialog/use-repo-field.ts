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
} from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { normalizePastedPath } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { pathSyntax, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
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

interface RepoActivationContext {
  readonly mode: FolderPickerMode
  readonly trimmedQuery: string
  readonly searchQuery: string
  readonly cursorMoved: boolean
  readonly subdirSplitBase: string
  readonly subdirFiltered: readonly string[]
  readonly browseItems: readonly string[]
  readonly browseDirBase: string
  readonly savedItems: readonly string[]
  readonly commitSelection: (nextPath: string, advance: boolean) => void
  readonly stepUpBrowse: () => boolean
  readonly exitBrowse: () => boolean
  readonly openFolderBrowser: () => void
}

function activateRepoAtIndex(ctx: RepoActivationContext, absoluteIndex: number, fromEnter: boolean): void {
  const { mode, trimmedQuery, searchQuery, subdirSplitBase, subdirFiltered, browseItems, browseDirBase, savedItems } =
    ctx
  if (
    fromEnter &&
    !ctx.cursorMoved &&
    (mode === "path-browse" || (mode === "folder-browse" && isRepoPathInput(trimmedQuery)))
  ) {
    const exactCandidate = stripTrailingSlash(expandHome(trimmedQuery))
    if (isExistingDir(exactCandidate)) {
      ctx.commitSelection(exactCandidate, true)
      return
    }
    const matched = subdirFiltered[absoluteIndex]
    if (matched) {
      ctx.commitSelection(joinPicked(trimmedQuery, subdirSplitBase, matched), true)
      return
    }
    ctx.commitSelection(trimmedQuery, true)
    return
  }
  if (mode === "path-browse") {
    const picked = subdirFiltered[absoluteIndex]
    if (picked) ctx.commitSelection(joinPicked(searchQuery, subdirSplitBase, picked), true)
    else if (trimmedQuery) ctx.commitSelection(trimmedQuery, true)
    return
  }
  if (mode === "folder-browse") {
    const picked = browseItems[absoluteIndex]
    if (picked === undefined) {
      if (isRepoPathInput(trimmedQuery)) ctx.commitSelection(trimmedQuery, true)
      return
    }
    if (picked === BROWSE_UP_ROW) ctx.stepUpBrowse()
    else if (picked === BROWSE_SELECT_HERE_ROW) {
      if (browseDirBase) ctx.commitSelection(browseDirBase, true)
    } else if (picked === BROWSE_BACK_ROW) ctx.exitBrowse()
    else ctx.commitSelection(`${browseDirBase}${picked}`, true)
    return
  }
  const picked = savedItems[absoluteIndex]
  if (picked === undefined) return
  if (picked === OPEN_FOLDER_ROW) ctx.openFolderBrowser()
  else ctx.commitSelection(picked, true)
}

function useRepoPickerDerived(
  opts: RepoFieldOpts,
  addedRepos: readonly string[],
  searchQuery: string,
  browsingDir: string | null,
  repoCursor: number,
) {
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
  return {
    repoOptions,
    duplicateNames,
    trimmedQuery,
    mode,
    saved,
    subdirSplit,
    subdirFiltered,
    browseDirBase,
    gitDirs,
    browseMiddle,
    browseItems,
    activeList,
    recentOffset,
    recentWindow: windowAround(saved.recent, clampCursor(repoCursor - recentOffset, saved.recent.length), listCap),
    browseWindow: windowAround(browseMiddle, clampCursor(repoCursor, browseMiddle.length), listCap),
    pathBrowseWindow: windowAround(subdirFiltered, repoCursor, listCap),
  }
}

export function useRepoField(opts: RepoFieldOpts) {
  const [selectedRepo, setSelectedRepo] = useState(() => opts.defaultRepo.trim())
  const [addedRepos, setAddedRepos] = useState<readonly string[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const searchQueryRef = useRef("")
  const cursorMovedRef = useRef(false)
  const [browsingDir, setBrowsingDir] = useState<string | null>(null)
  const [repoPicked, setRepoPicked] = useState(false)
  const [repoCursor, setRepoCursor] = useState(() => {
    const initialOptions = computeRepoOptions(opts.defaultRepo, opts.savedRepos)
    const initialSaved = buildSavedPicker({
      noFolderLabel: t("newTask.noFolder"),
      repoOptions: initialOptions,
      query: "",
    })
    return indexOfSelected(opts.defaultRepo.trim(), initialSaved.items)
  })

  const d = useRepoPickerDerived(opts, addedRepos, searchQuery, browsingDir, repoCursor)

  const wasFocused = useRef(opts.focused)
  useEffect(() => {
    if (opts.focused && !wasFocused.current) {
      searchQueryRef.current = ""
      setSearchQuery("")
      setBrowsingDir(null)
      setRepoPicked(false)
      const fresh = buildSavedPicker({ noFolderLabel: t("newTask.noFolder"), repoOptions: d.repoOptions, query: "" })
      setRepoCursor(indexOfSelected(selectedRepo, fresh.items))
    }
    wasFocused.current = opts.focused
  }, [opts.focused, d.repoOptions, selectedRepo])

  const expandedRepo = selectedRepo ? stripTrailingSlash(expandHome(selectedRepo)) : ""

  function commitSelection(nextPath: string, advance: boolean): void {
    const clean = nextPath === NO_FOLDER ? NO_FOLDER : stripTrailingSlash(expandHome(nextPath.trim()))
    if (clean && !d.repoOptions.some((r) => samePath(r, clean))) {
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
    if (d.mode !== "folder-browse" || !d.browseDirBase) return false
    const up = parentDir(d.browseDirBase)
    if (up === d.browseDirBase) return false
    enterBrowseDir(up, pathLeaf(stripTrailingSlash(d.browseDirBase)) || undefined)
    return true
  }

  function stepIntoBrowse(): boolean {
    if (d.mode !== "folder-browse") return false
    const picked = d.browseItems[repoCursor]
    if (!picked || picked === BROWSE_SELECT_HERE_ROW || picked === BROWSE_BACK_ROW) return false
    if (picked === BROWSE_UP_ROW) return stepUpBrowse()
    enterBrowseDir(`${d.browseDirBase}${picked}${pathSyntax(d.browseDirBase).sep}`)
    return true
  }

  function exitBrowse(): boolean {
    if (browsingDir === null) return false
    setBrowsingDir(null)
    searchQueryRef.current = ""
    cursorMovedRef.current = false
    setSearchQuery("")
    const fresh = buildSavedPicker({ noFolderLabel: t("newTask.noFolder"), repoOptions: d.repoOptions, query: "" })
    setRepoCursor(indexOfSelected(selectedRepo, fresh.items))
    return true
  }

  function completeRepo(): boolean {
    if (repoPicked) return false
    if (d.mode === "path-browse") {
      const picked = d.subdirFiltered[repoCursor]
      if (!picked) {
        if (d.trimmedQuery) commitSelection(d.trimmedQuery, false)
        return false
      }
      const next = joinDrill(searchQuery, d.subdirSplit.base, picked)
      if (next === searchQuery) return false
      setSearchQuery(next)
      setRepoCursor(0)
      return true
    }
    if (d.mode === "folder-browse") return stepIntoBrowse()
    if (!d.trimmedQuery) return false
    const picked = d.saved.items[repoCursor]
    if (picked === undefined || picked === OPEN_FOLDER_ROW) return false
    commitSelection(picked, false)
    return true
  }

  const activate = (absoluteIndex: number, fromEnter: boolean): void =>
    activateRepoAtIndex(
      {
        mode: d.mode,
        trimmedQuery: d.trimmedQuery,
        searchQuery,
        cursorMoved: cursorMovedRef.current,
        subdirSplitBase: d.subdirSplit.base,
        subdirFiltered: d.subdirFiltered,
        browseItems: d.browseItems,
        browseDirBase: d.browseDirBase,
        savedItems: d.saved.items,
        commitSelection,
        stepUpBrowse,
        exitBrowse,
        openFolderBrowser,
      },
      absoluteIndex,
      fromEnter,
    )

  return {
    repo: selectedRepo,
    searchQuery,
    isSearchEmpty: () => searchQueryRef.current === "",
    browsingDir,
    browseDirBase: d.browseDirBase,
    mode: d.mode,
    repoOptions: d.repoOptions,
    duplicateNames: d.duplicateNames,
    showNoFolder: d.saved.showNoFolder,
    recentOffset: d.recentOffset,
    recentWindow: d.recentWindow,
    browseWindow: d.browseWindow,
    browseMiddleLength: d.browseMiddle.length,
    pathBrowseWindow: d.pathBrowseWindow,
    gitDirs: d.gitDirs,
    activeList: d.activeList,
    repoCursor,
    repoPicked,
    expandedRepo,
    setSearchText: (v: string) => {
      const raw = stripNewlines(v)
      const normalized = normalizePastedPath(raw)
      const cleaned = isRepoPathInput(normalized) ? normalized : raw
      setRepoPicked(false)
      searchQueryRef.current = cleaned
      cursorMovedRef.current = false
      setSearchQuery(cleaned)
      setRepoCursor(0)
    },
    openFolderBrowser,
    stepUpBrowse,
    stepIntoBrowse,
    exitBrowse,
    completeRepo,
    onRepoSubmit: () => activate(repoCursor, true),
    selectRepoAt: (absoluteIndex: number) => {
      setRepoCursor(absoluteIndex)
      activate(absoluteIndex, false)
    },
    moveRepoCursor: (delta: 1 | -1) => {
      if (d.activeList.length === 0) return
      cursorMovedRef.current = true
      setRepoCursor((c) => clampCursor(c + delta, d.activeList.length))
    },
    reopenPicker: () => setRepoPicked(false),
  }
}
