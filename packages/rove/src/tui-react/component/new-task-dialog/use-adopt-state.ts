import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  type NewTaskInput,
  type PickerWindow,
  clampCursor,
  filterAdoptableByGlob,
  pickerVisibleRows,
  stripNewlines,
  windowAround,
} from "../../../tui/component/new-task-dialog/state"
import { t } from "../../i18n"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { toggleInSet, toggleSelectAll } from "./pure"

function useAdoptableDiscovery(
  active: boolean,
  expandedRepo: string,
  discoverAdoptable: ((repo: string) => Promise<readonly AdoptableWorktree[]>) | undefined,
): { adoptable: readonly AdoptableWorktree[] | undefined; adoptLoading: boolean; adoptError: string | null } {
  const [adoptable, setAdoptable] = useState<readonly AdoptableWorktree[] | undefined>(undefined)
  const [adoptLoading, setAdoptLoading] = useState(false)
  const [adoptError, setAdoptError] = useState<string | null>(null)

  useEffect(() => {
    if (!active) return
    let disposed = false
    setAdoptLoading(true)
    void (async () => {
      let list: readonly AdoptableWorktree[] = []
      let failed: string | null = null
      try {
        list = discoverAdoptable ? await discoverAdoptable(expandedRepo) : []
      } catch (err) {
        failed = errorMessage(err)
      }
      if (disposed) return
      setAdoptable(list)
      setAdoptError(failed)
      setAdoptLoading(false)
    })()
    return () => {
      disposed = true
    }
  }, [active, expandedRepo, discoverAdoptable])

  return { adoptable, adoptLoading, adoptError }
}

export function useAdoptState(args: {
  active: boolean
  expandedRepo: string
  vendor: VendorId
  discoverAdoptable: ((repo: string) => Promise<readonly AdoptableWorktree[]>) | undefined
  onSubmit: (v: NewTaskInput) => void
  setSubmitError: (e: string | null) => void
}) {
  const [adoptFilter, setAdoptFilter] = useState("")
  const [adoptCursor, setAdoptCursor] = useState(0)
  const [adoptSelected, setAdoptSelected] = useState<ReadonlySet<string>>(new Set())
  const { adoptable, adoptLoading, adoptError } = useAdoptableDiscovery(
    args.active,
    args.expandedRepo,
    args.discoverAdoptable,
  )

  const adoptList = useMemo(() => filterAdoptableByGlob(adoptable ?? [], adoptFilter), [adoptable, adoptFilter])
  const adoptWindow: PickerWindow = windowAround(
    adoptList.map((w) => w.path),
    adoptCursor,
    pickerVisibleRows(useTerminalSize().height),
  )
  const adoptVisible = adoptList.slice(adoptWindow.start, adoptWindow.start + adoptWindow.items.length)
  const adoptDiscoveredCount = (adoptable ?? []).length

  useEffect(() => {
    setAdoptCursor((c) => clampCursor(c, adoptList.length))
  }, [adoptList])

  const prevRepo = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (prevRepo.current !== undefined && prevRepo.current !== args.expandedRepo) {
      setAdoptSelected(new Set<string>())
      setAdoptCursor(0)
    }
    prevRepo.current = args.expandedRepo
  }, [args.expandedRepo])

  const toggleAdopt = (path: string): void => setAdoptSelected((prev) => toggleInSet(prev, path))

  function commitAdopt(): void {
    if (adoptList.length === 0) {
      args.setSubmitError(
        adoptError === null ? t("newTask.error.noAdoptable") : t("worktrees.loadFailed", { message: adoptError }),
      )
      return
    }
    const chosen =
      adoptSelected.size > 0
        ? adoptList.filter((w) => adoptSelected.has(w.path))
        : adoptList.slice(adoptCursor, adoptCursor + 1)
    if (chosen.length === 0) return
    args.onSubmit({
      mode: "adopt",
      repo: args.expandedRepo,
      vendor: args.vendor,
      adopt: chosen.map((w) => ({ worktreePath: w.path, branch: w.branch })),
    })
  }

  return {
    adoptFilter,
    adoptLoading,
    adoptError,
    adoptDiscoveredCount,
    adoptList,
    adoptWindow,
    adoptVisible,
    adoptCursor,
    adoptSelected,
    setAdoptFilterText: (v: string) => setAdoptFilter(stripNewlines(v)),
    toggleAdoptCursor: () => {
      const w = adoptList[adoptCursor]
      if (w) toggleAdopt(w.path)
    },
    pickAdoptAt: (absoluteIndex: number) => {
      const w = adoptList[absoluteIndex]
      if (!w) return
      setAdoptCursor(absoluteIndex)
      toggleAdopt(w.path)
    },
    adoptSelectAll: () =>
      setAdoptSelected((prev) =>
        toggleSelectAll(
          prev,
          adoptList.map((w) => w.path),
        ),
      ),
    moveAdoptCursor: (delta: 1 | -1) => {
      if (adoptList.length === 0) return
      setAdoptCursor((c) => clampCursor(c + delta, adoptList.length))
    },
    commitAdopt,
  }
}
