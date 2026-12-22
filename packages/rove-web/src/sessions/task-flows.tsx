import { firstLine } from "@sma1lboy/rove-client/lib/first-line.ts"
import { isDiskFull } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { landConfirmText, landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { ComponentProps } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { openTodos } from "../kanban/task-todos.ts"
import { lastReply } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../new-session/engine-prefill.ts"
import { tc } from "../shell/tui-copy.ts"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import { dialog, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { type LandNext, type LandPreflight, keptText, landNext, landText } from "./land/land-next.ts"

interface LandReply {
  readonly worktree?: { readonly removed: boolean; readonly reason?: string }
  readonly landedOn: string
  readonly commit: string
  readonly published?: { readonly prUrl: string | null; readonly prError: string | null }
}

const SYNC_CONFLICT = /SYNC_CONFLICT(?:: )?(.*)/
const SYNC_DIRTY = /SYNC_WORKTREE_DIRTY(?:: )?(.*)/
const landingTasks = new Set<string>()

export function landErrorText(err: unknown): string {
  const msg = errorText(err)
  const code = err instanceof BridgeRequestError ? err.code : msg
  if (code.includes("LAND_CONFLICT")) return tc("worktrees", "land.conflict", { files: msg })
  if (code.includes("MAIN_CHECKOUT_DIRTY")) return tc("worktrees", "land.dirtyBase")
  return tc("worktrees", "land.failed", { error: msg })
}

type LandTarget = Pick<TaskRow, "id" | "title" | "branch" | "machine">

interface LandExtras {
  readonly notes?: readonly string[]
  readonly confirmLabel?: string
  readonly onMerged?: (dialogOpen: () => boolean) => Promise<void>
  readonly escalate?: ComponentProps<typeof ConfirmDialog>["escalate"]
}

export async function landFlow(
  model: AppModel,
  task: LandTarget,
  onLanded?: () => void,
  extras: LandExtras = {},
): Promise<void> {
  if (task.machine) {
    publishFlow(model, task, task.machine.label, onLanded, extras.notes)
    return
  }
  if (landingTasks.has(task.id)) return
  landingTasks.add(task.id)
  let probe: LandPreflight
  try {
    probe = await model.client.request<LandPreflight>("task.landPreflight", { taskId: task.id })
  } catch (err) {
    toast(tc("worktrees", "land.failed", { error: errorText(err) }), "error")
    return
  } finally {
    landingTasks.delete(task.id)
  }
  const branch = task.branch || task.title
  const next = landNext(probe, branch)
  if (next) return offerNext(model, task, next, () => landFlow(model, task, onLanded, extras))
  if (probe.refusal) return toast(landRefusalText(landText, { ...probe, refusal: probe.refusal }, branch), "error")
  const row = model.tasks.get()?.tasks.find((row) => row.id === task.id)
  const prOpen = row?.pr?.lifecycle === "open" || row?.pr?.lifecycle === "ready_to_merge"
  const unchecked = openTodos(row ?? {}).length
  const box = (
    <ConfirmDialog
      title={tc("worktrees", "land.confirmTitle")}
      body={[
        landConfirmText(landText, probe, branch),
        ...(prOpen ? [t("land.prOpen", { number: row.pr?.number ?? "?" })] : []),
        ...(unchecked > 0 ? [t("files.landTodos", { count: unchecked })] : []),
        ...(extras.notes ?? []),
      ].join("\n\n")}
      confirmLabel={extras.confirmLabel ?? tc("worktrees", "land.button")}
      onConfirm={async () => {
        let res: LandReply
        try {
          res = await model.client.request<LandReply>("task.land", { taskId: task.id })
        } catch (err) {
          const text = landErrorText(err)
          if (!shown()) toast(text, "error")
          throw new Error(text)
        }
        if (res.published) publishedToast(branch, res.published)
        else landedToast(model, task, branch, probe, res)
        onLanded?.()
        if (!res.published) await extras.onMerged?.(shown)
      }}
      escalate={extras.escalate}
    />
  )
  const shown = () => dialog.get() === box
  dialog.set(box)
}

function offerNext(model: AppModel, task: LandTarget, next: LandNext, again: () => Promise<void>): void {
  const run = () => {
    if (next.step === "again") return again()
    return next.step === "archive"
      ? archiveFlow(model, { id: task.id, label: task.title })
      : askAgent(model, task.id, next.step)
  }
  dialog.set(
    <ConfirmDialog
      title={next.title}
      body={next.body}
      confirmLabel={next.label}
      onConfirm={async () => void window.setTimeout(run)}
    />,
  )
}

function landedToast(model: AppModel, task: LandTarget, branch: string, probe: LandPreflight, res: LandReply): void {
  const done = tc("worktrees", "land.done", { branch, landedOn: res.landedOn, commit: res.commit.slice(0, 8) })
  if (res.worktree && !res.worktree.removed) {
    const commit = { label: t("files.stripCommit"), run: () => void askAgent(model, task.id, "commit") }
    const text = `${done}\n${keptText(probe, res.worktree.reason)}`
    toast(text, "info", probe.keeps?.why === "uncommitted" ? { ...commit, taskId: task.id } : undefined)
    return
  }
  toast(done, "info", {
    label: t("files.stripArchive"),
    run: () => void archiveFlow(model, { id: task.id, label: task.title }),
    taskId: task.id,
  })
}

function publishedToast(branch: string, published: LandReply["published"]): void {
  if (published?.prUrl) toast(t("taskops.publishedPr", { branch, url: published.prUrl }))
  else toast(t("taskops.publishedNoPr", { branch, reason: firstLine(published?.prError ?? "") }), "error")
}

function publishFlow(
  model: AppModel,
  task: Pick<TaskRow, "id" | "title" | "branch">,
  host: string,
  onLanded?: () => void,
  notes: readonly string[] = [],
): void {
  const branch = task.branch || task.title
  const box = (
    <ConfirmDialog
      title={t("taskops.publishTitle")}
      body={[t("taskops.publishBody", { branch, host }), ...notes].join("\n\n")}
      confirmLabel={t("taskops.publishButton")}
      onConfirm={async () => {
        try {
          const res = await model.client.request<LandReply>("task.land", { taskId: task.id })
          publishedToast(branch, res.published)
        } catch (err) {
          if (dialog.get() !== box) toast(errorText(err), "error")
          throw err
        }
        onLanded?.()
      }}
    />
  )
  dialog.set(box)
}

export async function syncBaseFlow(model: AppModel, taskId: string): Promise<void> {
  try {
    const res = await model.client.request<{ baseRef: string; alreadyCurrent: boolean }>("task.syncBase", { taskId })
    toast(tc("tasks", res.alreadyCurrent ? "sync.alreadyCurrent" : "sync.done", { base: res.baseRef }))
  } catch (err) {
    const msg = errorText(err)
    const conflict = SYNC_CONFLICT.exec(msg)
    const dirty = SYNC_DIRTY.exec(msg)
    if (conflict) toast(tc("tasks", "sync.conflict", { files: conflict[1]?.trim() || "?" }), "error")
    else if (dirty) toast(tc("tasks", "sync.dirty", { files: dirty[1]?.trim() || "?" }), "error")
    else toast(tc("tasks", "sync.failed", { error: msg }), "error")
  }
}

export async function fixChecksFlow(model: AppModel, taskId: string): Promise<void> {
  try {
    const res = await model.client.request<{ outcome: "sent" | "none" | "unavailable"; detail?: string }>(
      "task.fixChecks",
      model.engineTarget(taskId),
    )
    if (res.outcome === "unavailable") {
      toast(tc("files", "toast.ciChecksUnavailable", { detail: firstLine(res.detail ?? "") }), "error")
    } else if (res.outcome === "none") toast(tc("files", "toast.ciNoFailingChecks"), "error")
    else toast(t("taskops.fixSent"))
  } catch (err) {
    toast(
      err instanceof BridgeRequestError && err.code === "INPUT_TYPED" ? t("land.inputTyped") : errorText(err),
      "error",
    )
  }
}

export async function openEditorFlow(model: AppModel, taskId: string): Promise<void> {
  try {
    const res = await model.client.request<{ outcome: "opened" | "noEditor" | "failed"; label?: string }>(
      "task.openEditor",
      { taskId },
    )
    if (res.outcome === "noEditor") toast(tc("tasks", "toast.noEditor"), "error")
    else if (res.outcome === "failed")
      toast(tc("tasks", "toast.openWorktreeFailed", { label: res.label ?? "" }), "error")
  } catch (err) {
    toast(
      isDiskFull(err)
        ? tc("tasks", "toast.noDiskSpace")
        : tc("tasks", "toast.worktreeErrorGeneric", { message: errorText(err) }),
      "error",
    )
  }
}

function childrenOf(model: AppModel, id: string): readonly TaskRow[] {
  const payload = model.tasks.get()
  return [...(payload?.tasks ?? []), ...(payload?.archived ?? [])].filter((task) => task.parentTaskId === id)
}

export function sandboxRows(model: AppModel): readonly { alias: string; sandboxOwner?: string }[] {
  const rows = lastReply<{ machines?: { alias: string; sandbox?: boolean; sandboxOwner?: string }[] }>(
    model,
    "machines.list",
  )?.machines
  return (rows ?? []).filter((row) => row.sandbox)
}

function deleteBody(model: AppModel, task: Pick<TaskRow, "id" | "kind" | "workspaceOn">): string {
  const machine = task.workspaceOn
  if (!machine) return tc("tasks", task.kind === "dir" ? "confirm.deleteBodyDir" : "confirm.deleteBodyTask")
  const box = sandboxRows(model).find((row) => row.alias === machine)
  if (!box) return tc("tasks", "confirm.deleteBodyRemote", { machine })
  if (box.sandboxOwner)
    return tc("tasks", box.sandboxOwner === task.id ? "confirm.deleteBodySandboxOwner" : "confirm.deleteBodySandbox", {
      machine,
    })
  const others = (model.tasks.get()?.tasks ?? []).some((row) => row.workspaceOn === machine && row.id !== task.id)
  return tc("tasks", others ? "confirm.deleteBodySandbox" : "confirm.deleteBodySandboxLast", { machine })
}

export function deleteTaskDialog(
  model: AppModel,
  task: Pick<TaskRow, "id" | "title" | "label" | "branch" | "kind" | "workspaceOn">,
) {
  const children = childrenOf(model, task.id)
  const hasChildren = children.length > 0
  const remove = (opts: { readonly force?: true; readonly cascade?: true }) =>
    model.act("task.delete", { taskId: task.id, ...opts }).then(() => {
      for (const row of opts.cascade ? [task, ...children] : [task]) forgetUnsent(row.id)
    })
  const forceBody = (err: unknown) =>
    `${tc("worktrees", "delete.forceBody", { branch: task.branch || task.title })}\n\n${tc("worktrees", "delete.forceReason", { reason: errorText(err).replace(`task ${task.id} `, "") })}`
  return (
    <ConfirmDialog
      title={
        hasChildren
          ? tc("tasks", "confirm.childrenTitle", { title: task.label, count: String(children.length) })
          : tc("tasks", task.kind === "dir" ? "confirm.deleteTitleDir" : "confirm.deleteTitle", { title: task.label })
      }
      body={hasChildren ? tc("tasks", "confirm.childrenBody") : deleteBody(model, task)}
      confirmLabel={tc("tasks", hasChildren ? "confirm.childrenPromote" : "confirm.deleteConfirm")}
      onConfirm={() => remove({})}
      {...(hasChildren
        ? { secondary: { label: tc("tasks", "confirm.childrenCascade"), onConfirm: () => remove({ cascade: true }) } }
        : {})}
      escalate={{
        when: (err) => err instanceof BridgeRequestError && err.code === "DIRTY_WORKTREE",
        title: tc("tasks", "confirm.forceDeleteTitle", { title: task.label }),
        body: forceBody,
        label: tc("tasks", "confirm.forceDeleteConfirm"),
        run: (secondary) => remove(secondary ? { cascade: true, force: true } : { force: true }),
      }}
    />
  )
}

export async function archiveFlow(
  model: AppModel,
  task: Pick<TaskRow, "id" | "label" | "archived">,
  doneKey = "archive.done",
): Promise<void> {
  const archived = task.archived !== true
  const title = task.label
  const run = async (opts: { readonly force?: true; readonly promote?: true }) => {
    await model.act("task.archive", { taskId: task.id, archived, ...opts })
    toast(tc("tasks", archived ? doneKey : "archive.restored", { title }))
  }
  const busyEscalate = (optsFor: (secondary: boolean) => { readonly promote?: true }) => ({
    when: (err: unknown) => archived && err instanceof BridgeRequestError && err.code === "TASK_BUSY",
    title: tc("tasks", "archive.busyTitle"),
    body: () => tc("tasks", "archive.busyBody", { title }),
    label: tc("tasks", "archive.busyConfirm"),
    run: (secondary: boolean) => run({ ...optsFor(secondary), force: true }),
  })
  const attempt = async (opts: { readonly promote?: true }) => {
    try {
      await run(opts)
    } catch (err) {
      if (archived && err instanceof BridgeRequestError && err.code === "TASK_BUSY") {
        dialog.set(
          <ConfirmDialog
            title={tc("tasks", "archive.busyTitle")}
            body={tc("tasks", "archive.busyBody", { title })}
            confirmLabel={tc("tasks", "archive.busyConfirm")}
            onConfirm={() => run({ ...opts, force: true })}
          />,
        )
        return
      }
      toast(tc("tasks", archived ? "archive.failed" : "archive.restoreFailed", { error: errorText(err) }), "error")
    }
  }
  const children = archived ? (model.tasks.get()?.tasks ?? []).filter((row) => row.parentTaskId === task.id) : []
  const box = archived ? sandboxRows(model).find((row) => row.sandboxOwner === task.id) : undefined
  if (box)
    return dialog.set(
      <ConfirmDialog
        title={tc("tasks", "confirm.archiveSandboxTitle", { title })}
        body={tc("tasks", "confirm.archiveSandboxBody", { machine: box.alias })}
        confirmLabel={tc("tasks", "confirm.archiveSandboxConfirm")}
        onConfirm={() => run({})}
        escalate={busyEscalate(() => ({}))}
      />,
    )
  if (children.length === 0) return attempt({})
  dialog.set(
    <ConfirmDialog
      title={tc("tasks", "confirm.childrenTitle", { title, count: String(children.length) })}
      body={tc("tasks", "confirm.archiveChildrenBody")}
      confirmLabel={tc("tasks", "confirm.childrenPromote")}
      onConfirm={() => run({ promote: true })}
      secondary={{ label: tc("tasks", "confirm.archiveChildrenAll"), onConfirm: () => run({}) }}
      escalate={busyEscalate((secondary) => (secondary ? {} : { promote: true }))}
    />,
  )
}

export function forgetProjectDialog(model: AppModel, repo: string, title: string) {
  return (
    <ConfirmDialog
      title={tc("tasks", "confirm.forgetProjectTitle", { title })}
      body={tc("tasks", "confirm.forgetProjectBody")}
      confirmLabel={tc("tasks", "confirm.forgetProjectConfirm")}
      onConfirm={async () => {
        try {
          await model.client.request("project.forget", { repo })
        } catch (err) {
          throw new Error(tc("tasks", "toast.forgetProjectFailed", { error: errorText(err) }))
        }
      }}
    />
  )
}
