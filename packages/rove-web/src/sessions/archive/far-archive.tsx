import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { FarArchiveProblem } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { everyRow, rowOf } from "../../lib/every-row.ts"
import { type TasksEdit, archiveEdit, subtree } from "../../lib/optimistic.ts"
import type { AppModel } from "../../model.ts"
import { tc } from "../../shell/tui-copy.ts"
import { dialog, dismissToastsAbout, toast } from "../../ui.ts"
import { ConfirmDialog } from "../../ui/controls/dialogs.tsx"
import { onceKey } from "../../unsent/log.ts"
import { WHY } from "./archive-plan.ts"

export interface FarOptions {
  readonly promote?: true
  readonly force?: true
  readonly sure?: true
}

export interface FarJob {
  readonly id: string
  readonly taskIds: readonly string[]
  readonly undo: () => Promise<void>
}

const PROBLEM_TOAST_MS = 30_000

export function farMachine(model: AppModel, taskId: string): string | undefined {
  if (!model.tasks.get()?.farArchives) return undefined
  return everyRow(model).find((row) => row.id === taskId)?.machine?.id
}

export function submitFar(model: AppModel, machine: string, taskIds: readonly string[], opts: FarOptions = {}): FarJob {
  const id = onceKey()
  const rows = everyRow(model)
  const covers = new Map(taskIds.map((root) => [root, opts.promote ? [root] : [...subtree(rows, root)]]))
  const children = opts.promote ? rows.filter((row) => row.parentTaskId === taskIds[0]).map((row) => row.id) : undefined
  let off = false
  const edit: TasksEdit = (payload) => {
    off ||= payload.farArchives?.some((problem) => problem.id === id) ?? false
    return off ? payload : taskIds.reduce((next, root) => archiveEdit(root, true, opts.promote === true)(next), payload)
  }
  const label = labelOf(model)
  const sent = model
    .optimistic(edit, () => model.client.request("task.archiveFar", { once: id, machine, taskIds, ...opts }))
    .then(
      () => true,
      (err) => {
        dismissToastsAbout(id)
        if (!off)
          toast(
            tc("tasks", "archive.failed", { error: `${taskIds.map(label).join("\n")}\n${errorText(err)}` }),
            "error",
          )
        return false
      },
    )
  return {
    id,
    taskIds,
    undo: async () => {
      off = true
      let restored = false
      const back: TasksEdit = (payload) => {
        restored ||= payload.farArchives?.some((problem) => problem.id === id) ?? false
        if (restored) return payload
        return taskIds.reduce(
          (next, root) => archiveEdit(root, false, false, covers.get(root), children)(next),
          payload,
        )
      }
      await model.optimistic(back, async () => (await sent) && sendUndo(model, id))
    },
  }
}

const sendUndo = (model: AppModel, id: string) =>
  model.client.request("task.archiveFarEnd", { once: `${id}-undo`, id, undo: true })

export const undoFailed = (err: unknown) =>
  toast(tc("tasks", "archive.restoreFailed", { error: errorText(err) }), "error")

const labelOf = (model: AppModel) => (id: string) => rowOf(model, id)?.label ?? id

function typing(): boolean {
  const at = document.activeElement
  return (
    dialog.get() !== null ||
    (at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select")))
  )
}

function ask(model: AppModel, problem: FarArchiveProblem, on: string): void {
  const label = labelOf(model)
  const { machine, promote, id } = problem
  const blocked = (row: FarArchiveProblem["refused"][number]) =>
    row.rows.length === 0 || row.rows.some((one) => one.blocked && one.blocked !== "unknown")
  const why = (row: FarArchiveProblem["refused"][number]) =>
    [...new Set(row.rows.map((one) => (one.blocked ? WHY[one.blocked]() : t("menu.archiveFarLost"))))].join(" · ") ||
    t("menu.archiveFarBusy")
  const lines = (rows: FarArchiveProblem["refused"]) =>
    rows.map((row) => `${label(row.taskId)} · ${why(row)}`).join("\n")
  const only = problem.refused.length === 1 && problem.failed.length === 0 ? problem.refused[0] : undefined
  const force = only !== undefined && blocked(only)
  const askable = force ? problem.refused : problem.refused.filter((row) => !blocked(row))
  const held = problem.refused.filter((row) => !askable.includes(row))
  if (held.length > 0)
    toast(`${t("menu.archiveFarHeld", { machine: on })}\n${lines(held)}`, "warning", undefined, PROBLEM_TOAST_MS)
  if (askable.length === 0) return
  const send = async () => {
    const job = submitFar(
      model,
      machine,
      askable.map((row) => row.taskId),
      { ...(promote ? { promote } : {}), ...(force ? { force } : { sure: true }) },
    )
    const count = askable.length
    toast(
      count === 1 ? t("menu.archivedOne") : t("menu.archivedMany", { count }),
      "info",
      { label: tc("tasks", "archive.undo"), run: () => void job.undo().catch(undoFailed), outlivesTask: true },
      undefined,
      job.id,
    )
  }
  const open = () =>
    dialog.set(
      force ? (
        <ConfirmDialog
          title={tc("tasks", "archive.busyTitle")}
          body={[tc("tasks", "archive.busyBody", { title: label(only.taskId) }), `${on}\n${lines(askable)}`].join(
            "\n\n",
          )}
          confirmLabel={tc("tasks", "archive.busyConfirm")}
          onConfirm={send}
        />
      ) : (
        <ConfirmDialog
          title={t(askable.length === 1 ? "menu.archiveAskOne" : "menu.archiveAsk", { count: askable.length })}
          body={`${on}\n${lines(askable)}`}
          confirmLabel={tc("tasks", "menu.archive")}
          tone="danger"
          onConfirm={send}
        />
      ),
    )
  if (!typing()) return void open()
  toast(
    `${t("menu.archiveFarHeld", { machine: on })}\n${lines(askable)}`,
    "question",
    { label: t("menu.archiveFarReview"), run: open, taskId: askable[0]?.taskId },
    PROBLEM_TOAST_MS,
    `${id}-ask`,
  )
}

function show(model: AppModel, problem: FarArchiveProblem): void {
  const { id, machine, promote, failed } = problem
  const label = labelOf(model)
  const on = [...problem.refused, ...failed].map((row) => rowOf(model, row.taskId)?.machine?.label)[0] ?? machine
  dismissToastsAbout(id)
  if (failed.length > 0) {
    const why = [...new Set(failed.map((row) => reason(row)))].join("\n")
    const names = failed.map((row) => label(row.taskId)).join("\n")
    const run = problem.undo
      ? () => void sendUndo(model, id).catch(undoFailed)
      : () =>
          void submitFar(
            model,
            machine,
            failed.map((row) => row.taskId),
            promote ? { promote } : {},
          )
    toast(
      t(problem.undo ? "menu.archiveFarUndoFailed" : "menu.archiveFarFailed", { names, machine: on, error: why }),
      "error",
      { label: t("menu.archiveFarRetry"), run, taskId: failed[0]?.taskId, outlivesTask: true },
      PROBLEM_TOAST_MS,
      id,
    )
  }
  if (problem.refused.length > 0) ask(model, problem, on)
}

function reason({ code, error }: FarArchiveProblem["failed"][number]): string {
  if (code === "MACHINE_UNREACHABLE") return t("menu.archiveFarOffline")
  if (code === "MACHINE_NO_ANSWER") return t("menu.archiveFarUnsure")
  if (code === "NOT_ARCHIVED") return t("menu.archiveFarDropped")
  return errorText(new BridgeRequestError(code ?? "INTERNAL", error))
}

export function watchFarArchives(model: AppModel): void {
  let seen = new Set<string>()
  const look = () => {
    if (document.visibilityState !== "visible" || !model.hasLiveTasks()) return
    const problems = model.tasks.get()?.farArchives ?? []
    const now = new Set(problems.map((problem) => problem.id))
    const fresh = problems.filter((problem) => !seen.has(problem.id))
    seen = now
    for (const problem of fresh) {
      show(model, problem)
      model.client.request("task.archiveFarEnd", { once: `${problem.id}-seen`, id: problem.id }).catch(() => {})
    }
  }
  model.tasks.subscribe(look)
  document.addEventListener("visibilitychange", look)
  look()
}
