import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { ComponentProps } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { everyRow } from "../lib/every-row.ts"
import { subtree } from "../lib/optimistic.ts"
import { once } from "../lib/press/once.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { sandboxRows } from "../sessions/archive/archive-plan.ts"
import { type FarJob, byMachine, farMachine, submitFar, undoFailed } from "../sessions/archive/far-archive.tsx"
import { landFlow } from "../sessions/task-flows.tsx"
import { tc } from "../shell/tui-copy.ts"
import { dialog, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import type { DiffReply } from "./compare-data.ts"

interface Left {
  readonly row: TaskRow
  readonly busy: boolean
  readonly reason: string
}

class LeftBehind extends Error {
  constructor(readonly left: readonly Left[]) {
    super(leftNames(left))
  }
}

const attemptName = (row: TaskRow): string => (row.engine ? `${row.engine.name} (${row.branch})` : row.label)
const names = (rows: readonly TaskRow[]): string => rows.map(attemptName).join(", ")
const leftNames = (left: readonly Left[]): string =>
  left.map(({ row, reason }) => t("compare.leftItem", { name: attemptName(row), reason })).join("\n")

async function archivePlan(model: AppModel, others: readonly TaskRow[]) {
  const rows = everyRow(model)
  const reach = (row: TaskRow) => {
    const ids = subtree(rows, row.id)
    return [row, ...rows.filter((task) => task.id !== row.id && ids.has(task.id))]
  }
  await requestRemembered(model, "machines.list")
  const owners = new Set(sandboxRows(model).map((row) => row.sandboxOwner))
  const sandboxed = others.filter((row) => reach(row).some((task) => owners.has(task.id)))
  const targets = others.filter((row) => !sandboxed.includes(row))
  const busy = targets.filter((row) =>
    reach(row).some((task) => ["running", "permission_needed"].includes(task.activity?.state ?? "")),
  )
  return {
    targets,
    busy,
    notes: [
      ...(busy.length > 0 ? [t("compare.archiveBusy", { count: busy.length, names: names(busy) })] : []),
      ...(sandboxed.length > 0
        ? [t("compare.archiveSandbox", { count: sandboxed.length, names: names(sandboxed) })]
        : []),
    ],
  }
}

interface Gone {
  readonly id: string
  readonly only?: readonly string[]
}

async function bringBack(model: AppModel, gone: readonly Gone[], jobs: readonly FarJob[]) {
  for (const job of jobs) void job.undo().catch(undoFailed)
  const results = await Promise.allSettled(
    gone.map(({ id, only }) => model.act("task.archive", { taskId: id, archived: false, ...(only ? { only } : {}) })),
  )
  const failed = results.flatMap((r) => (r.status === "rejected" ? [errorText(r.reason)] : []))
  if (failed.length > 0) toast(tc("tasks", "archive.restoreFailed", { error: failed.join("\n") }), "error")
}

async function archiveAttempts(model: AppModel, rows: readonly TaskRow[], force: readonly TaskRow[]) {
  const left: Left[] = []
  const jobs: FarJob[] = []
  const gone: Gone[] = []
  let count = 0
  const { here, away } = byMachine(model, rows)
  for (const [machine, far] of away) {
    count += far.length
    for (const forced of [false, true]) {
      const ids = far.filter((row) => force.includes(row) === forced).map((row) => row.id)
      if (ids.length > 0) jobs.push(submitFar(model, machine, ids, forced ? { force: true } : {}))
    }
  }
  for (const row of here) {
    if (model.tasks.get() && !everyRow(model).some((task) => task.id === row.id)) continue
    try {
      if ((await archivePlan(model, [row])).targets.length === 0) throw new Error(t("compare.leftSandbox"))
      const res = await model.act<{ readonly changed?: readonly string[] } | undefined>("task.archive", {
        taskId: row.id,
        archived: true,
        ...(force.includes(row) ? { force: true } : {}),
      })
      gone.push({ id: row.id, only: res?.changed })
      count++
    } catch (err) {
      const busy = err instanceof BridgeRequestError && err.code === "TASK_BUSY"
      left.push({ row, busy, reason: busy ? t("compare.leftBusy") : errorText(err) })
    }
  }
  if (count > 0)
    toast(
      t("compare.archived", { count }),
      "info",
      { label: tc("tasks", "archive.undo"), run: () => void bringBack(model, gone, jobs), outlivesTask: true },
      undefined,
      jobs[0]?.id,
    )
  return left
}

function archiveStep(model: AppModel, plan: Awaited<ReturnType<typeof archivePlan>>, leftLead: string) {
  let left: readonly Left[] = []
  const tell = () => toast(t("compare.leftToast", { names: leftNames(left) }), "error")
  return {
    async run(dialogOpen: () => boolean) {
      left = await archiveAttempts(model, plan.targets, plan.busy)
      if (left.length === 0) return
      if (!dialogOpen()) return tell()
      throw new LeftBehind(left)
    },
    escalate: {
      when: (err: unknown) => err instanceof LeftBehind,
      label: t("compare.leftRetry"),
      title: t("compare.leftTitle"),
      body: () => `${leftLead}\n${leftNames(left)}`,
      async run() {
        left = await archiveAttempts(
          model,
          left.map(({ row }) => row),
          left.filter(({ busy }) => busy).map(({ row }) => row),
        )
        if (left.length > 0) tell()
      },
    } satisfies ComponentProps<typeof ConfirmDialog>["escalate"],
  }
}

async function markKept(model: AppModel, keep: TaskRow, round: readonly TaskRow[]): Promise<boolean> {
  if (farMachine(model, keep.id) !== undefined) {
    const marks = round.filter((row) => (row.id === keep.id) !== (row.kept === true))
    try {
      await Promise.all(marks.map((row) => model.act("task.keep", { taskId: row.id, kept: row.id === keep.id })))
      return true
    } catch (err) {
      toast(t("compare.keepFailed", { error: errorText(err) }), "error")
      return false
    }
  }
  try {
    for (const other of round) {
      if (other.id !== keep.id && other.kept) await model.act("task.keep", { taskId: other.id, kept: false })
    }
    if (!keep.kept) await model.act("task.keep", { taskId: keep.id, kept: true })
    return true
  } catch (err) {
    toast(t("compare.keepFailed", { error: errorText(err) }), "error")
    return false
  }
}

async function planOthers(model: AppModel, pick: TaskRow, round: readonly TaskRow[]) {
  try {
    return await archivePlan(
      model,
      round.filter((row) => row.id !== pick.id),
    )
  } catch (err) {
    toast(errorText(err), "error")
    return null
  }
}

export async function keepAttempt(model: AppModel, keep: TaskRow, round: readonly TaskRow[]): Promise<void> {
  await once(
    `keep:${keep.groupId ?? keep.id}`,
    "",
    async () => {
      if (!(await markKept(model, keep, round))) return
      const plan = await planOthers(model, keep, round)
      if (!plan) return
      if (plan.targets.length === 0) {
        if (plan.notes.length > 0) toast(plan.notes.join("\n"), "error")
        return
      }
      const step = archiveStep(model, plan, t("compare.leftHere"))
      if (plan.notes.length === 0) return step.run(() => false)
      const box = (
        <ConfirmDialog
          title={t("compare.archiveTitle")}
          body={[t("compare.archiveBody", { count: plan.targets.length }), ...plan.notes].join("\n\n")}
          confirmLabel={t("compare.archiveConfirm")}
          tone="primary"
          onConfirm={() => step.run(() => dialog.get() === box)}
          escalate={step.escalate}
        />
      )
      dialog.set(box)
    },
    { silent: true },
  )
}

async function publishAttempt(model: AppModel, winner: TaskRow, others: number, onLanded?: () => void): Promise<void> {
  try {
    const diff = await model.client.request<DiffReply>("diff.files", { taskId: winner.id })
    const uncommitted = diff.files.filter((file) => file.scope === "working").length
    return landFlow(model, winner, onLanded, {
      notes: [
        ...(uncommitted > 0 ? [t("compare.publishUncommitted", { count: uncommitted })] : []),
        ...(others > 0 ? [t("compare.publishOthers", { count: others })] : []),
      ],
    })
  } catch (err) {
    toast(errorText(err), "error")
  }
}

export async function landAttempt(
  model: AppModel,
  winner: TaskRow,
  round: readonly TaskRow[],
  onLanded?: () => void,
): Promise<void> {
  if (winner.machine) return publishAttempt(model, winner, round.length - 1, onLanded)
  const plan = await planOthers(model, winner, round)
  if (!plan) return
  const count = plan.targets.length
  const step = archiveStep(model, plan, t("compare.leftLanded"))
  return landFlow(model, winner, onLanded, {
    notes: [...(count > 0 ? [t("compare.landArchives", { count })] : []), ...plan.notes],
    ...(count > 0 ? { confirmLabel: t("compare.landArchive") } : {}),
    onMerged: async (dialogOpen) => {
      await markKept(model, winner, round)
      await step.run(dialogOpen)
    },
    escalate: step.escalate,
  })
}

export async function unkeepAttempt(model: AppModel, row: TaskRow): Promise<void> {
  await once(
    `unkeep:${row.groupId ?? row.id}`,
    "",
    async () => {
      try {
        await model.act("task.keep", { taskId: row.id, kept: false })
      } catch (err) {
        toast(t("compare.keepFailed", { error: errorText(err) }), "error")
      }
    },
    { silent: true },
  )
}
