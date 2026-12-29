import { firstLine } from "@sma1lboy/rove-client/lib/first-line.ts"
import { failedText, isDiskFull } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type LandPr, landConfirmText, landPrText, landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"
import { checkpointsLeftTexts, removalBody } from "@sma1lboy/rove-core/lib/pure/removal-body.ts"
import { type Landed, landedText, publishedReposText } from "@sma1lboy/rove-core/lib/pure/repo-results.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import type { ComponentProps } from "react"
import type { PublishedRepo, TaskDeleted, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { openTodos } from "../kanban/task-todos.ts"
import { everyRow } from "../lib/every-row.ts"
import { once, say } from "../lib/press/once.ts"
import type { AppModel } from "../model.ts"
import { askAgent, engineTab, showEngine } from "../new-session/engine-prefill.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { codeHost } from "../review/code-home.ts"
import { commitNow } from "../review/commit-run.ts"
import { tc } from "../shell/tui-copy.ts"
import { forgetUnsent } from "../transcript/outbox-store.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { ConfirmDialog, DialogShell } from "../ui/controls/dialogs.tsx"
import { archiveFlow } from "./archive/archive-flow.tsx"
import { sandboxRows } from "./archive/archive-plan.ts"
import { deleteFar, farMachine } from "./archive/far-archive.tsx"
import { type LandNext, type LandPreflight, keptText, landNext, landRemoves, landText } from "./land/land-next.ts"

interface LandReply extends Landed {
  readonly worktree?: { readonly removed: boolean; readonly reason?: string }
  readonly published?: {
    readonly prUrl: string | null
    readonly prError: string | null
    readonly repos?: readonly PublishedRepo[]
    readonly othersUnread?: true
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
        if (res.published) publishedToast(branch, codeHost(task) ?? "", res.published)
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

function commitInChat(model: AppModel, taskId: string): void {
  showEngine(model, taskId, engineTab(model, taskId))
  void commitNow(model, taskId)
}

function offerNext(model: AppModel, task: LandTarget, next: LandNext, again: () => Promise<void>): void {
  const run = () => {
    if (next.step === "again") return again()
    if (next.step === "commit") return commitInChat(model, task.id)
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
  const done = landedText(landText, res, branch)
  if (res.worktree && !res.worktree.removed) {
    const commit = { label: t("files.stripCommit"), run: () => commitInChat(model, task.id) }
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

function publishedToast(branch: string, host: string, published: LandReply["published"]): void {
  if (published?.repos) publishedReposToast(published.repos)
  else if (published?.othersUnread)
    toast(
      [
        tc("worktrees", "land.publishedOthersUnread", { branch, host }),
        published.prUrl ?? firstLine(published.prError ?? ""),
      ]
        .filter(Boolean)
        .join("\n"),
      "error",
    )
  else if (published?.prUrl) toast(t("taskops.publishedPr", { branch, url: published.prUrl }))
  else toast(t("taskops.publishedNoPr", { branch, reason: firstLine(published?.prError ?? "") }), "error")
}

function publishedReposToast(repos: readonly PublishedRepo[]): void {
  const { summary, lines, failed } = publishedReposText(landText, repos)
  toast([summary, ...lines].join("\n"), failed ? "error" : "info")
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
    count > 1
      ? tc("worktrees", "land.publishReposBody", { count, host })
      : t("taskops.publishBody", { branch, repo, host })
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
          publishedToast(branch, host, res.published)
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
  const key = `sync:${taskId}`
  const title = everyRow(model).find((task) => task.id === taskId)?.label ?? taskId
  try {
    const res = await once(
      key,
      t("taskops.syncing", { title }),
      () => model.client.request<{ baseRef: string; alreadyCurrent: boolean }>("task.syncBase", { taskId }),
      { taskId },
    )
    if (!res) return
    say(key, tc("tasks", res.alreadyCurrent ? "sync.alreadyCurrent" : "sync.done", { base: res.baseRef, title }))
  } catch (err) {
    const msg = errorText(err)
    const conflict = SYNC_CONFLICT.exec(msg)
    const dirty = SYNC_DIRTY.exec(msg)
    if (conflict) say(key, tc("tasks", "sync.conflict", { files: conflict[1]?.trim() || "?" }), "error")
    else if (dirty) say(key, tc("tasks", "sync.dirty", { files: dirty[1]?.trim() || "?" }), "error")
    else
      say(
        key,
        failedText(err, msg, (error) => tc("tasks", "sync.failed", { error })),
        "error",
      )
  }
}

export async function fixChecksFlow(model: AppModel, taskId: string, quiet = false): Promise<void> {
  const key = `fix:${taskId}`
  const title = everyRow(model).find((task) => task.id === taskId)?.label ?? taskId
  try {
    const res = await once(
      key,
      t("taskops.fixSending", { title }),
      () =>
        model.client.request<{ outcome: "sent" | "none" | "unavailable"; detail?: string }>(
          "task.fixChecks",
          model.engineTarget(taskId),
        ),
      quiet ? { silent: true } : { taskId },
    )
    if (!res) return
    if (res.outcome === "unavailable") {
      say(key, tc("files", "toast.ciChecksUnavailable", { detail: firstLine(res.detail ?? "") }), "error")
    } else if (res.outcome === "none") say(key, tc("files", "toast.ciNoFailingChecks"), "error")
    else say(key, t("taskops.fixSent"))
  } catch (err) {
    say(
      key,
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
      /* act-ok: 3 editor opens after the reply */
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
  const others = (model.tasks.get()?.tasks ?? []).filter((row) => row.id !== task.id)
  const body = removalBody(
    { id: task.id, kind: task.kind, machine },
    sandboxRows(model).map((row) => ({ alias: row.alias, owner: row.sandboxOwner })),
    others.map((row) => row.workspaceOn),
  )
  return tc("tasks", `confirm.${body}`, machine ? { machine } : undefined)
}

export function deleteTaskDialog(
  model: AppModel,
  task: Pick<TaskRow, "id" | "title" | "label" | "branch" | "kind" | "workspaceOn">,
) {
  const children = childrenOf(model, task.id)
  const hasChildren = children.length > 0
  const rows = [task, ...(model.tasks.get()?.tasks ?? []), ...(model.tasks.get()?.archived ?? [])]
  const machine = farMachine(model, task.id)
  const remove = async (opts: { readonly force?: true; readonly cascade?: true }) => {
    if (machine !== undefined) return void deleteFar(model, machine, [task.id], opts)
    await model.act<TaskDeleted>("task.delete", { taskId: task.id, ...opts }).then((done) => {
      const lost = checkpointsLeftTexts(
        done?.checkpointsLeft,
        (id) => rows.find((row) => row.id === id)?.label,
        (key, params) => tc("tasks", `toast.${key}`, params),
      )
      for (const text of lost) toast(text, "error")
      for (const row of opts.cascade ? [task, ...children] : [task]) forgetUnsent(row.id)
    })
  }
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
