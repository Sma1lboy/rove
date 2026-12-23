import { firstLine } from "@sma1lboy/rove-client/lib/first-line.ts"
import { isDiskFull } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type LandPr, landConfirmText, landPrText, landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import type { ComponentProps } from "react"
import type { PublishedRepo, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { openTodos } from "../kanban/task-todos.ts"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { askAgent } from "../new-session/engine-prefill.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { codeHost } from "../review/code-home.ts"
import { tc } from "../shell/tui-copy.ts"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { ConfirmDialog, DialogShell } from "../ui/controls/dialogs.tsx"
import { archiveFlow } from "./archive/archive-flow.tsx"
import { sandboxRows } from "./archive/archive-plan.ts"
import { type LandNext, type LandPreflight, keptText, landNext, landRemoves, landText } from "./land/land-next.ts"

interface LandReply {
  readonly worktree?: { readonly removed: boolean; readonly reason?: string }
  readonly landedOn: string
  readonly commit: string
  readonly published?: {
    readonly prUrl: string | null
    readonly prError: string | null
    readonly repos?: readonly PublishedRepo[]
  }
}

const SYNC_CONFLICT = /SYNC_CONFLICT(?:: )?(.*)/
const SYNC_DIRTY = /SYNC_WORKTREE_DIRTY(?:: )?(.*)/
const landingTasks = new Map<string, () => boolean>()
const LAND_WAIT_MS = 400

export function landErrorText(err: unknown): string {
  const msg = errorText(err)
  const code = err instanceof BridgeRequestError ? err.code : msg
  if (code.includes("LAND_CONFLICT")) return tc("worktrees", "land.conflict", { files: msg })
  if (code.includes("MAIN_CHECKOUT_DIRTY")) return tc("worktrees", "land.dirtyBase")
  return tc("worktrees", "land.failed", { error: msg })
}

type LandTarget = Pick<TaskRow, "id" | "title" | "branch" | "machine" | "workspaceOn">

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
  if (landingTasks.get(task.id)?.() === false) return
  const host = codeHost(task)
  const wait = (
    <DialogShell title={host ? t("taskops.publishTitle") : tc("worktrees", "land.confirmTitle")}>
      <div className={DIALOG_BODY}>
        <p className="flex items-center gap-2 text-muted-foreground" aria-live="polite">
          {t("files.landChecking")}
          <Dots />
        </p>
        <div className={ACTIONS}>
          <Button onClick={closeDialog}>{t("dialog.cancel")}</Button>
        </div>
      </div>
    </DialogShell>
  )
  let asked = false
  const dropped = () => asked && dialog.get() !== wait
  landingTasks.set(task.id, dropped)
  const slow = setTimeout(() => {
    if (dialog.get()) return
    asked = true
    dialog.set(wait)
  }, LAND_WAIT_MS)
  let probe: LandPreflight
  try {
    probe = await model.client.request<LandPreflight>("task.landPreflight", { taskId: task.id, prs: true })
    if (dropped()) return
  } catch (err) {
    if (dropped()) return
    if (host && err instanceof BridgeRequestError && err.code === "MACHINE_VERSION_SKEW")
      return publishFlow(model, task, host, onLanded, [t("taskops.publishPrUnread"), ...(extras.notes ?? [])])
    toast(tc("worktrees", "land.failed", { error: errorText(err) }), "error")
    return
  } finally {
    clearTimeout(slow)
    if (landingTasks.get(task.id) === dropped) landingTasks.delete(task.id)
    if (dialog.get() === wait) closeDialog()
  }
  const branch = task.branch || task.title
  if (host) probe = publishProbe(probe)
  const next = landNext(probe, branch)
  if (next) return offerNext(model, task, next, () => landFlow(model, task, onLanded, extras))
  if (probe.refusal) return toast(landRefusalText(landText, { ...probe, refusal: probe.refusal }, branch), "error")
  const row = everyRow(model).find((row) => row.id === task.id)
  const unchecked = openTodos(row ?? {}).length
  const todos = unchecked > 0 ? [t("files.landTodos", { count: unchecked })] : []
  if (host) {
    const prs = publishPrs(probe, row)
    return publishFlow(
      model,
      task,
      host,
      onLanded,
      [...todos, ...(probe.prs || prs.length > 0 ? [] : [t("taskops.publishPrUnread")]), ...(extras.notes ?? [])],
      prs,
    )
  }
  const box = (
    <ConfirmDialog
      title={tc("worktrees", "land.confirmTitle")}
      body={[landConfirmText(landText, probe, branch), ...todos, ...(extras.notes ?? [])].join("\n\n")}
      confirmLabel={extras.confirmLabel ?? tc("worktrees", "land.button")}
      tone={landRemoves(probe) ? "danger" : "primary"}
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

const PUBLISH_REFUSALS: ReadonlySet<string | undefined> = new Set([
  "EMPTY_BRANCH",
  "EMPTY_BRANCH_DIRTY_WORKTREE",
  "MISSING_REF",
])

const publishProbe = ({ conflicts: _, refusal, ...probe }: LandPreflight): LandPreflight =>
  refusal && PUBLISH_REFUSALS.has(refusal) ? { ...probe, refusal } : probe

function publishPrs(probe: LandPreflight, row: TaskRow | undefined): readonly LandPr[] {
  if (probe.prs) return probe.prs
  const open = row?.pr?.lifecycle === "open" || row?.pr?.lifecycle === "ready_to_merge"
  return open ? [{ state: "open", number: row?.pr?.number }] : []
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
      tone="primary"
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
  if (published?.repos) publishedReposToast(published.repos)
  else if (published?.prUrl) toast(t("taskops.publishedPr", { branch, url: published.prUrl }))
  else toast(t("taskops.publishedNoPr", { branch, reason: firstLine(published?.prError ?? "") }), "error")
}

function publishedReposToast(repos: readonly PublishedRepo[]): void {
  const lines = repos.map(({ name, pushed, pr, prError, error, unchanged }) => {
    if (unchanged) return t("machines.publishedRepoSame", { name })
    if (!pushed) return t("machines.publishedRepoFailed", { name, reason: firstLine(error ?? "?") })
    if (pr) return t("machines.publishedRepoPr", { name, url: pr.url })
    return t("machines.publishedRepoNoPr", { name, reason: firstLine(prError ?? "?") })
  })
  const pushed = repos.filter((repo) => repo.pushed).length
  const text = [t("machines.publishedRepos", { pushed, count: repos.length }), ...lines].join("\n")
  toast(text, repos.some((repo) => !repo.unchanged && !repo.pr) ? "error" : "info")
}

function publishFlow(
  model: AppModel,
  task: Pick<TaskRow, "id" | "title" | "branch">,
  host: string,
  onLanded?: () => void,
  notes: readonly string[] = [],
  prs: readonly LandPr[] = [],
): void {
  const branch = task.branch || task.title
  const rows = everyRow(model)
  const row = rows.find((row) => row.id === task.id)
  const repo = row?.repo ? projectNamer(rows)(row) : ""
  const count = 1 + (row?.extraRepoCount ?? 0)
  const open = count === 1 && prs.length === 1 && prs[0]?.state === "open" ? prs[0] : undefined
  const ask =
    count > 1 ? t("machines.publishReposBody", { count, host }) : t("taskops.publishBody", { branch, repo, host })
  const body = open
    ? t("taskops.publishOpenBody", { branch, repo, host, number: open.number ?? "?" })
    : [ask, ...prs.map((pr) => landPrText(landText, pr))].join("\n\n")
  const box = (
    <ConfirmDialog
      title={t("taskops.publishTitle")}
      body={[body, ...notes].join("\n\n")}
      confirmLabel={t(open ? "taskops.publishOpenButton" : "taskops.publishButton")}
      tone="primary"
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

export async function openEditorFlow(model: AppModel, task: TaskRow): Promise<void> {
  const host = codeHost(task)
  if (host) return toast(t("elsewhere.editor", { host }))
  try {
    const res = await model.client.request<{ outcome: "opened" | "noEditor" | "failed"; label?: string }>(
      "task.openEditor",
      { taskId: task.id },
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
