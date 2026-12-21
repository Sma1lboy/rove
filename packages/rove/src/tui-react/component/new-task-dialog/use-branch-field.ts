import { expandHome } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { DEFAULT_BASE_REF, getCurrentBranch, listLocalBranches } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { useEffect, useMemo, useState } from "react"
import {
  type PickerWindow,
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
  const [branchCursor, setBranchCursor] = useState(0)

  const branches = useMemo(() => listLocalBranches(opts.expandedRepo), [opts.expandedRepo])
  const branchFiltered = useMemo(() => filterBranches(branches, baseRef), [branches, baseRef])
  const branchWindow: PickerWindow = windowAround(branchFiltered, branchCursor, opts.pickerRows)

  useEffect(() => {
    if (!opts.expandedRepo || baseRefTouched) return
    const current = getCurrentBranch(opts.expandedRepo)
    if (current) setBaseRef(current)
  }, [opts.expandedRepo, baseRefTouched])

  function setBaseRefText(v: string): void {
    setBaseRefTouched(true)
    setBaseRef(stripNewlines(v))
    setBranchCursor(0)
  }

  function pickBranchAt(absoluteIndex: number): void {
    const name = branchFiltered[absoluteIndex]
    if (!name) return
    setBaseRef(name)
    setBaseRefTouched(true)
    setBranchCursor(absoluteIndex)
    opts.onPicked()
  }

  function onBaseRefSubmit(): void {
    setBaseRef(resolveBaseRef(baseRef, branchFiltered, branchCursor))
    setBaseRefTouched(true)
    opts.onResolved()
  }

  function moveBranchCursor(delta: 1 | -1): void {
    if (branchFiltered.length === 0) return
    setBranchCursor((c) => clampCursor(c + delta, branchFiltered.length))
  }

  function resetBranchCursor(): void {
    setBranchCursor(0)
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
    resetBranchCursor,
  }
}
