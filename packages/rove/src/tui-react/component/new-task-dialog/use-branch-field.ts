import { expandHome } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { DEFAULT_BASE_REF, getCurrentBranch, listLocalBranches } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { useEffect, useMemo, useState } from "react"
import {
  type PickerWindow,
  branchRowFor,
  clampCursor,
  filterBranches,
  resolveBaseRef,
  stripNewlines,
  windowAround,
} from "../../../tui/component/new-task-dialog/state"

export type BranchFieldOpts = {
  expandedRepo: string
  pickerRows: number
  defaultRepo: string
  initialBaseRef?: string
  onResolved: () => void
  onPicked: () => void
}

export function useBranchField(opts: BranchFieldOpts) {
  const [baseRef, setBaseRef] = useState(
    () => opts.initialBaseRef || (getCurrentBranch(expandHome(opts.defaultRepo.trim())) ?? DEFAULT_BASE_REF),
  )
  const [baseRefTouched, setBaseRefTouched] = useState(() => Boolean(opts.initialBaseRef))
  const [moved, setMoved] = useState<number | null>(null)

  const branches = useMemo(() => listLocalBranches(opts.expandedRepo), [opts.expandedRepo])
  const branchFiltered = useMemo(() => filterBranches(branches, baseRef), [branches, baseRef])
  const branchCursor = moved ?? branchRowFor(baseRef, branchFiltered)
  const branchWindow: PickerWindow = windowAround(branchFiltered, branchCursor, opts.pickerRows)

  useEffect(() => {
    if (!opts.expandedRepo || baseRefTouched) return
    const current = getCurrentBranch(opts.expandedRepo)
    if (current) setBaseRef(current)
  }, [opts.expandedRepo, baseRefTouched])

  function setBaseRefText(v: string): void {
    setBaseRefTouched(true)
    setBaseRef(stripNewlines(v))
    setMoved(null)
  }

  function pickBranchAt(absoluteIndex: number): void {
    const name = branchFiltered[absoluteIndex]
    if (!name) return
    setBaseRef(name)
    setBaseRefTouched(true)
    setMoved(null)
    opts.onPicked()
  }

  function onBaseRefSubmit(): void {
    setBaseRef(resolveBaseRef(baseRef, branchFiltered, branchCursor))
    setBaseRefTouched(true)
    setMoved(null)
    opts.onResolved()
  }

  function moveBranchCursor(delta: 1 | -1): void {
    if (branchFiltered.length === 0) return
    setMoved(clampCursor(branchCursor + delta, branchFiltered.length))
  }

  const movedBaseRef = (): string => (moved === null ? baseRef : (branchFiltered[moved] ?? baseRef))

  function keepMovedBranch(): void {
    if (moved === null) return
    setBaseRef(movedBaseRef())
    setBaseRefTouched(true)
    setMoved(null)
  }

  return {
    baseRef,
    branches,
    branchFiltered,
    branchWindow,
    branchCursor,
    setBaseRefText,
    pickBranchAt,
    onBaseRefSubmit,
    moveBranchCursor,
    movedBaseRef,
    keepMovedBranch,
  }
}
