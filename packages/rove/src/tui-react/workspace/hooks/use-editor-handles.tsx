import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { severalReposNote } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import { useRef } from "react"
import type { FocusContextValue } from "../../context/focus"
import { useT } from "../../i18n"
import { useLatest } from "../../lib/use-latest"
import { requestCreatePR, takeCreatePR, useCreatePR } from "../actions/use-create-pr"
import { requestFixCI, takeFixCI, useFixCI } from "../actions/use-fix-ci"
import { requestResolveConflicts, takeResolveConflicts, useResolveConflicts } from "../actions/use-resolve-conflicts"
import { remoteTaskOf } from "../hub-singleton.ts"
import { useFileOpenActions } from "./use-file-open-actions"

export interface UseEditorHandlesOpts {
  orchestrator: RemoteOrchestrator
  worktree: string | null
  selectedId: string | null
  focus: FocusContextValue
  notifyError: (msg: string) => void
  activateTask: (taskId: string) => void
}

export interface UseEditorHandlesResult {
  onEditorTabReady: (open: (command: readonly string[], label: string) => void) => void
  onEngineSendReady: (send: (text: string) => boolean) => void
  onEnginePasteReady: (paste: (text: string) => boolean) => void
  onDiffTabReady: (open: (relPath: string, label: string, base?: string) => void) => void
  onOpenFile: (relPath: string) => void
  onOpenDiff: (relPath: string, base?: string) => void
  onCreatePR: () => void
  onCreatePRFor: (taskId: string) => void
  onFixChecks: (taskId: string) => void
  onResolveConflicts: (taskId: string) => void
  onMention: (relPath: string) => void
}

export function mentionText(relPath: string): string {
  return `@${relPath}`
}

export function mentionAction(
  pasteToEngineFn: {
    readonly current: ((text: string) => boolean) | null
  },
  onRefused: () => void,
): (relPath: string) => void {
  return (relPath) => {
    const paste = pasteToEngineFn.current
    if (!paste || !paste(mentionText(relPath))) onRefused()
  }
}

export function useEditorHandles(opts: UseEditorHandlesOpts): UseEditorHandlesResult {
  const { orchestrator, worktree, selectedId, focus, notifyError, activateTask } = opts
  const t = useT()

  const openEditorTabFn = useRef<((command: readonly string[], label: string) => void) | null>(null)
  const sendToEngineFn = useRef<((text: string) => boolean) | null>(null)
  const pasteToEngineFn = useRef<((text: string) => boolean) | null>(null)
  const openDiffTabFn = useRef<((relPath: string, label: string, base?: string) => void) | null>(null)

  const selectedWorktreeRef = useLatest(worktree)

  const createPR = useCreatePR({
    worktree,
    sendToEngineFn,
    selectedWorktreeRef,
    notifyError,
    reposNote: () => severalReposNote(selectedId === null ? undefined : orchestrator.getTask(selectedId)),
  })

  const fixCI = useFixCI({
    worktree,
    sendToEngineFn,
    selectedWorktreeRef,
    notifyError,
    getTask: (taskId) => {
      const task = orchestrator.getTask(taskId)
      return task
        ? { branch: task.branch, ...(task.prStatus?.number === undefined ? {} : { prNumber: task.prStatus.number }) }
        : null
    },
    fetchChecks: (taskId) => orchestrator.failingChecks(taskId),
  })

  const resolveConflicts = useResolveConflicts({
    worktree,
    sendToEngineFn,
    selectedWorktreeRef,
    notifyError,
    getBranch: (taskId) => orchestrator.getTask(taskId)?.branch ?? null,
  })

  const { openFileInEditor, openDiff } = useFileOpenActions({
    orch: orchestrator,
    worktree,
    selectedId,
    focus,
    openEditorTabFn,
    openDiffTabFn,
    selectedWorktreeRef,
  })

  const unlessAway =
    <A extends unknown[]>(taskIdOf: (...args: NoInfer<A>) => string | null, act: (...args: A) => void) =>
    (...args: A): void => {
      const there = remoteTaskOf(taskIdOf(...args) ?? "")
      if (there) notifyError(t("tasks.machine.onlyThere", { host: there.machine }))
      else act(...args)
    }
  const selected = () => selectedId

  return {
    onEditorTabReady: (open) => {
      openEditorTabFn.current = open
    },
    onEngineSendReady: (send) => {
      sendToEngineFn.current = send
      if (takeCreatePR(selectedId)) void createPR()
      const parked = takeFixCI(selectedId)
      if (parked) void fixCI(parked)
      const parkedResolve = takeResolveConflicts(selectedId)
      if (parkedResolve) void resolveConflicts(parkedResolve)
    },
    onEnginePasteReady: (paste) => {
      pasteToEngineFn.current = paste
    },
    onDiffTabReady: (open) => {
      openDiffTabFn.current = open
    },
    onOpenFile: unlessAway(selected, (relPath: string) => void openFileInEditor(relPath)),
    onOpenDiff: unlessAway(selected, openDiff),
    onCreatePR: unlessAway(selected, () => void createPR()),
    onCreatePRFor: unlessAway(
      (taskId) => taskId,
      (taskId: string) => {
        requestCreatePR(taskId)
        activateTask(taskId)
      },
    ),
    onFixChecks: unlessAway(
      (taskId) => taskId,
      (taskId: string) => {
        if (taskId === selectedId) return void fixCI(taskId)
        requestFixCI(taskId)
        activateTask(taskId)
      },
    ),
    onResolveConflicts: unlessAway(
      (taskId) => taskId,
      (taskId: string) => {
        if (taskId === selectedId) return void resolveConflicts(taskId)
        requestResolveConflicts(taskId)
        activateTask(taskId)
      },
    ),
    onMention: unlessAway(
      selected,
      mentionAction(pasteToEngineFn, () => notifyError(t("files.mentionNoEngine"))),
    ),
  }
}
