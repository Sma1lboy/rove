import { expandHome, joinPicked } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  cloneRepo,
  deriveFolderName,
  findAvailableFolderName,
  resolveCloneTarget,
  validateCloneTarget,
  validateGitUrl,
} from "@sma1lboy/rove-core/worktree/clone.ts"
import { DEFAULT_BASE_REF } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { useEffect, useState } from "react"
import { completeRepoInput } from "../../../tui/component/new-task-dialog/repo-field"
import {
  type Field,
  type NewTaskInput,
  type PickerWindow,
  clampCursor,
  pickerVisibleRows,
  stripNewlines,
  windowAround,
} from "../../../tui/component/new-task-dialog/state"
import { t } from "../../i18n"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { useDerivedDir } from "./use-derived-dir"

type CloneStateArgs = {
  defaultCloneParent: string | undefined
  vendor: VendorId
  modelEffort?: string
  model?: string
  tier?: string
  onSubmit: (v: NewTaskInput) => void
  setField: (f: Field) => void
  setSubmitError: (e: string | null) => void
}

async function runCloneCommit(ctx: {
  cloneUrl: string
  cloneParent: string
  cloneFolder: string
  cloneBaseRef: string
  args: CloneStateArgs
  setCloneInFlight: (v: boolean) => void
  setCloneProgress: (v: string) => void
}): Promise<void> {
  const { cloneUrl, cloneParent, cloneFolder, cloneBaseRef, args, setCloneInFlight, setCloneProgress } = ctx
  const urlReason = validateGitUrl(cloneUrl)
  if (urlReason) {
    args.setSubmitError(urlReason)
    args.setField("cloneUrl")
    return
  }
  const targetReason = validateCloneTarget(cloneParent, cloneFolder)
  if (targetReason) {
    args.setSubmitError(targetReason)
    const folder = cloneFolder.trim()
    const folderStructurallyBad = !folder || folder.includes("/") || folder.includes("\\")
    const parentAtFault = !folderStructurallyBad && validateCloneTarget(cloneParent, "__rove_probe__") != null
    args.setField(parentAtFault ? "cloneParent" : "cloneFolder")
    return
  }
  const target = resolveCloneTarget(cloneParent, cloneFolder)
  setCloneInFlight(true)
  setCloneProgress(t("newTask.clone.progressInto", { target }))
  const result = await cloneRepo(cloneUrl.trim(), target, (line) => setCloneProgress(line))
  setCloneInFlight(false)
  if (!result.ok) {
    args.setSubmitError(t("newTask.error.cloneFailed", { error: result.error }))
    args.setField("cloneUrl")
    return
  }
  const b = cloneBaseRef.trim() || DEFAULT_BASE_REF
  args.onSubmit({
    repo: result.path,
    baseRef: b,
    vendor: args.vendor,
    ...(args.modelEffort ? { modelEffort: args.modelEffort } : {}),
    ...(args.model ? { model: args.model } : {}),
    ...(args.tier ? { tier: args.tier } : {}),
    cloned: { parentDir: expandHome(cloneParent.trim()) },
  })
}

export function useCloneState(args: CloneStateArgs) {
  const [cloneUrl, setCloneUrl] = useState("")
  const [cloneParent, setCloneParent] = useState(args.defaultCloneParent?.trim() ? args.defaultCloneParent : "~/")
  const [cloneFolder, setCloneFolder] = useState("")
  const [cloneFolderTouched, setCloneFolderTouched] = useState(false)
  const [cloneBaseRef, setCloneBaseRef] = useState(DEFAULT_BASE_REF)
  const [cloneInFlight, setCloneInFlight] = useState(false)
  const [cloneProgress, setCloneProgress] = useState("")
  const [cloneParentCursor, setCloneParentCursor] = useState(0)
  const [cloneParentPicked, setCloneParentPicked] = useState(false)

  const { split: cloneParentSplit, filtered: cloneParentFiltered } = useDerivedDir(cloneParent)
  const cloneParentWindow: PickerWindow = windowAround(
    cloneParentFiltered,
    cloneParentCursor,
    pickerVisibleRows(useTerminalSize().height),
  )

  useEffect(() => {
    if (cloneFolderTouched) return
    setCloneFolder(findAvailableFolderName(cloneParent, deriveFolderName(cloneUrl)))
  }, [cloneUrl, cloneParent, cloneFolderTouched])

  function onCloneParentSubmit(): void {
    const picked = cloneParentFiltered[cloneParentCursor]
    if (picked) {
      setCloneParent(joinPicked(cloneParent, cloneParentSplit.base, picked))
      setCloneParentCursor(0)
      setCloneParentPicked(true)
    }
    args.setField("cloneFolder")
  }

  function completeCloneParent(): boolean {
    if (cloneParentPicked) return false
    const done = completeRepoInput({
      value: cloneParent,
      mode: "browse",
      highlighted: cloneParentFiltered[cloneParentCursor],
      baseExpanded: cloneParentSplit.base,
      repoOptions: [],
    })
    if (!done) return false
    setCloneParent(done.value)
    setCloneParentCursor(0)
    return true
  }

  function selectCloneParentAt(absoluteIndex: number): void {
    const picked = cloneParentFiltered[absoluteIndex]
    if (!picked) return
    setCloneParent(joinPicked(cloneParent, cloneParentSplit.base, picked))
    setCloneParentCursor(absoluteIndex)
    setCloneParentPicked(true)
    args.setField("cloneFolder")
  }

  return {
    cloneUrl,
    cloneParent,
    cloneFolder,
    cloneBaseRef,
    cloneInFlight,
    cloneProgress,
    cloneParentFiltered,
    cloneParentWindow,
    cloneParentCursor,
    cloneParentPicked,
    completeCloneParent,
    setCloneUrlText: (v: string) => setCloneUrl(stripNewlines(v)),
    setCloneParentText: (v: string) => {
      setCloneParentPicked(false)
      setCloneParent(stripNewlines(v))
      setCloneParentCursor(0)
    },
    setCloneFolderText: (v: string) => {
      setCloneFolderTouched(true)
      setCloneFolder(stripNewlines(v))
    },
    setCloneBaseRefText: (v: string) => setCloneBaseRef(stripNewlines(v)),
    onCloneParentSubmit,
    selectCloneParentAt,
    moveParentCursor: (delta: 1 | -1) => {
      if (cloneParentFiltered.length === 0) return
      setCloneParentCursor((c) => clampCursor(c + delta, cloneParentFiltered.length))
    },
    commitClone: () =>
      cloneInFlight
        ? Promise.resolve()
        : runCloneCommit({
            cloneUrl,
            cloneParent,
            cloneFolder,
            cloneBaseRef,
            args,
            setCloneInFlight,
            setCloneProgress,
          }),
  }
}
