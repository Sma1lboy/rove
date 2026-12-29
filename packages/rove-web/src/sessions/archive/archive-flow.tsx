import { failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { ArchivePreflightRow, TaskRow } from "rove-bridge/protocol"
import { isConversation } from "../../bots/bots.ts"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { everyRow } from "../../lib/every-row.ts"
import { subtree } from "../../lib/optimistic.ts"
import { once } from "../../lib/press/once.ts"
import { sendAll } from "../../lib/send-all.ts"
import type { AppModel } from "../../model.ts"
import { tc } from "../../shell/tui-copy.ts"
import { dialog, toast } from "../../ui.ts"
import { ConfirmDialog } from "../../ui/controls/dialogs.tsx"
import { WHY, archivePlan, askedTasks, busyKind, sandboxRows } from "./archive-plan.ts"
import { type FarJob, byMachine, farMachine, submitFar, undoFailed } from "./far-archive.tsx"

type Target = Pick<TaskRow, "id" | "label" | "archived">
type ArchiveReply = { readonly changed?: readonly string[]; readonly promoted?: readonly string[] } | undefined
interface Gone {
  readonly id: string
  readonly only?: readonly string[]
  readonly adopt?: readonly string[]
}

const NAMED = 8

function named(rows: readonly { readonly label: string }[]): string {
  const more = rows.length - NAMED
  return (
    rows
      .slice(0, NAMED)
      .map((row) => row.label)
      .join("\n") + (more > 0 ? `\n+${more}` : "")
  )
}

export const archiveLabel = (count: number) => (count === 1 ? t("menu.archiveOne") : t("menu.archiveMany", { count }))

const isLive = (model: AppModel, task: TaskRow): boolean =>
  Object.values(task.tabStatus ?? {}).some((tab) => tab.alive) ||
  (model.tabs?.get()[task.id] ?? []).some((tab) => tab.alive || tab.engineAlive)

async function preflight(model: AppModel, ids: readonly string[]): Promise<readonly ArchivePreflightRow[]> {
  const here = ids.filter((id) => farMachine(model, id) === undefined)
  const asked = askedTasks(model)
  const far = everyRow(model)
    .filter((task) => ids.includes(task.id) && !here.includes(task.id))
    .map((task) => ({ taskId: task.id, live: isLive(model, task) ? 1 : 0, blocked: busyKind(task, asked) }))
  if (here.length === 0) return far
  const reply = await model.client
    .request<{ tasks: readonly ArchivePreflightRow[] }>("task.archivePreflight", { taskIds: here })
    .catch(() => null)
  const rows = [...(reply?.tasks ?? []), ...far]
  const read = new Set(rows.map((row) => row.taskId))
  const unread = everyRow(model).filter((task) => ids.includes(task.id) && !read.has(task.id) && isLive(model, task))
  return [...rows, ...unread.map((task) => ({ taskId: task.id, live: 1, blocked: "unknown" as const }))]
}

const checking = <T,>(key: string, label: string, run: () => Promise<T>, on?: { readonly taskId?: string }) =>
  once(`archive:${key}`, label, run, on)

const losesTalk = (going: readonly TaskRow[], checked: readonly ArchivePreflightRow[]): boolean =>
  checked.some((row) => row.lost && going.some((task) => task.id === row.taskId))

function stopNotes(going: readonly TaskRow[], checked: readonly ArchivePreflightRow[]): string[] {
  const rows = new Map(checked.map((row) => [row.taskId, row]))
  const live = going.filter((task) => (rows.get(task.id)?.live ?? 0) > 0)
  const lost = going.filter((task) => rows.get(task.id)?.lost)
  const unsure = going.filter((task) => rows.get(task.id)?.backgroundUnknown)
  const both = lost.filter((task) => unsure.includes(task))
  const only = (list: readonly TaskRow[]) => list.filter((task) => !both.includes(task))
  const under = (key: string, list: readonly TaskRow[]) => (list.length > 0 ? `${t(key)}\n${named(list)}` : "")
  return [
    live.length > 0 ? t(live.length === 1 ? "menu.archiveStopsOne" : "menu.archiveStops", { count: live.length }) : "",
    under("menu.archiveLost", only(lost)),
    under("menu.archiveBackgroundUnknown", only(unsure)),
    under("menu.archiveLostAndUnknown", both),
  ].filter(Boolean)
}

async function undo(
  model: AppModel,
  gone: readonly Gone[],
  open: { taskId: string | null; tabId: string | null },
  jobs: readonly FarJob[],
) {
  for (const job of jobs) void job.undo().catch(undoFailed)
  const rows = model.tasks.get()?.archived ?? []
  const byId = new Map(gone.map((row) => [row.id, row]))
  const here = gone.filter(({ id }) => !jobs.some((job) => job.taskIds.includes(id)))
  const back = here.map(({ id }) => rows.find((row) => row.id === id) ?? ({ id, label: id } as TaskRow))
  const results = await sendAll(model, back, "task.archive", ({ id }) => {
    const { only, adopt } = byId.get(id) ?? {}
    return { archived: false, ...(only ? { only } : {}), ...(adopt ? { adopt } : {}) }
  })
  const failed = results.flatMap((r) => (r.status === "rejected" ? [errorText(r.reason)] : []))
  if (failed.length > 0) toast(tc("tasks", "archive.restoreFailed", { error: failed.join("\n") }), "error")
  if (open.taskId && gone.some((row) => row.id === open.taskId || row.only?.includes(open.taskId as string)))
    model.select(open.taskId, open.tabId)
}

function archivedToast(
  model: AppModel,
  text: string,
  gone: readonly Gone[],
  open: { taskId: string | null; tabId: string | null },
  jobs: readonly FarJob[] = [],
): void {
  toast(
    text,
    "info",
    {
      label: tc("tasks", "archive.undo"),
      run: () => void undo(model, gone, open, jobs),
      taskId: gone[0]?.id,
      outlivesTask: true,
    },
    undefined,
    jobs[0]?.id,
  )
}

const openNow = (model: AppModel) => model.selection?.get() ?? { taskId: null, tabId: null }

export async function archiveMany(model: AppModel, tasks: readonly TaskRow[], done: () => void = () => {}) {
  const [first] = tasks
  if (first && tasks.length === 1) return archiveFlow(model, first, "archive.done", done)
  const picked = new Set(tasks.map((task) => task.id))
  const rows = everyRow(model)
  const reach = new Set([...picked].flatMap((id) => [...subtree(rows, id)]))
  const ids = rows.filter((task) => reach.has(task.id)).map((task) => task.id)
  const checked = await checking(ids.join(","), t("taskops.archiveCheckingMany", { count: ids.length }), () =>
    preflight(model, ids),
  )
  if (!checked) return
  const plan = archivePlan(model, picked, checked)
  const skipped = plan.tasks.flatMap((task) => {
    const why = picked.has(task.id) ? plan.blocked.get(task.id) : undefined
    return why ? [{ label: `${task.label} · ${why}` }] : []
  })
  const left = skipped.length > 0 ? [`${t("menu.archiveSkipped")}\n${named(skipped)}`] : []
  if (plan.roots.length === 0) return toast([t("menu.archiveNothing"), ...left].join("\n"), "error")
  const along = plan.going.filter((task) => !picked.has(task.id))
  const flagged = new Set(checked.filter((row) => row.lost || row.backgroundUnknown).map((row) => row.taskId))
  const plain = plan.going.filter((task) => picked.has(task.id) && !flagged.has(task.id))
  dialog.set(
    <ConfirmDialog
      title={t(plan.going.length === 1 ? "menu.archiveAskOne" : "menu.archiveAsk", { count: plan.going.length })}
      body={[
        ...(plain.length > 0 ? [named(plain)] : []),
        ...(along.length > 0 ? [`${t("menu.archiveAlong")}\n${named(along)}`] : []),
        ...stopNotes(plan.going, checked),
        ...left,
      ].join("\n\n")}
      confirmLabel={tc("tasks", "menu.archive")}
      tone={losesTalk(plan.going, checked) ? "danger" : "primary"}
      onConfirm={async () => {
        const open = openNow(model)
        const { here, away } = byMachine(model, plan.roots)
        const jobs = [...away].map(([machine, rows]) =>
          submitFar(
            model,
            machine,
            rows.map((task) => task.id),
          ),
        )
        const results = await sendAll<ArchiveReply>(model, here, "task.archive", () => ({ archived: true }))
        const gone: Gone[] = [
          ...jobs.flatMap((job) => job.taskIds.map((id) => ({ id }))),
          ...here.flatMap((task, i) => {
            const r = results[i]
            return r?.status === "fulfilled" ? [{ id: task.id, only: r.value?.changed }] : []
          }),
        ]
        const failed = here.flatMap((task, i) => {
          const r = results[i]
          return r?.status === "rejected" ? [`${task.label}: ${errorText(r.reason)}`] : []
        })
        const count = new Set(gone.flatMap(({ id }) => [...subtree(plan.tasks, id)])).size
        if (count > 0) {
          const text = count === 1 ? t("menu.archivedOne") : t("menu.archivedMany", { count })
          archivedToast(model, text, gone, open, jobs)
        }
        done()
        if (failed.length > 0) toast(failed.join("\n"), "error")
      }}
    />,
  )
}

export async function archiveFlow(
  model: AppModel,
  task: Target,
  doneKey = "archive.done",
  done: () => void = () => {},
): Promise<void> {
  const archived = task.archived !== true
  const title = task.label
  const run = async (opts: { readonly force?: true; readonly promote?: true }) => {
    const open = openNow(model)
    const machine = archived ? farMachine(model, task.id) : undefined
    if (machine !== undefined) {
      const job = submitFar(model, machine, [task.id], opts)
      archivedToast(model, tc("tasks", doneKey, { title }), [{ id: task.id }], open, [job])
      return done()
    }
    const res = await model.act<ArchiveReply>("task.archive", { taskId: task.id, archived, ...opts })
    if (!archived) toast(tc("tasks", "archive.restored", { title }))
    else if (opts.promote && !res?.promoted) toast(tc("tasks", doneKey, { title }))
    else
      archivedToast(
        model,
        tc("tasks", doneKey, { title }),
        [{ id: task.id, only: res?.changed, adopt: res?.promoted }],
        open,
      )
    done()
  }
  const busyEscalate = (optsFor: (secondary: boolean) => { readonly promote?: true }) => ({
    when: (err: unknown) => archived && err instanceof BridgeRequestError && err.code === "TASK_BUSY",
    title: tc("tasks", "archive.busyTitle"),
    body: () => tc("tasks", "archive.busyBody", { title }),
    label: tc("tasks", "archive.busyConfirm"),
    run: (secondary: boolean) => run({ ...optsFor(secondary), force: true }),
  })
  const askBusy = (notes: readonly string[] = []) =>
    dialog.set(
      <ConfirmDialog
        title={tc("tasks", "archive.busyTitle")}
        body={[tc("tasks", "archive.busyBody", { title }), ...notes].join("\n\n")}
        confirmLabel={tc("tasks", "archive.busyConfirm")}
        onConfirm={() => run({ force: true })}
      />,
    )
  const attempt = async () => {
    try {
      await run({})
    } catch (err) {
      if (archived && err instanceof BridgeRequestError && err.code === "TASK_BUSY") return askBusy()
      const key = archived ? "archive.failed" : "archive.restoreFailed"
      toast(
        failedText(err, errorText(err), (error) => tc("tasks", key, { error })),
        "error",
      )
    }
  }
  if (!archived) return attempt()
  const box = sandboxRows(model).find((row) => row.sandboxOwner === task.id)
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
  const rows = everyRow(model)
  const reach = subtree(rows, task.id)
  const going = rows.filter((row) => reach.has(row.id))
  const checked = going.some((row) => isLive(model, row) || farMachine(model, row.id))
    ? await checking(task.id, t("taskops.archiveChecking", { title }), () => preflight(model, [...reach]), {
        taskId: task.id,
      })
    : []
  if (!checked) return
  const notes = stopNotes(going, checked)
  const busy = checked.flatMap(({ taskId, blocked }) => {
    const row = blocked && going.find((item) => item.id === taskId)
    return row ? [{ label: `${row.label} · ${WHY[blocked]()}` }] : []
  })
  const children = rows.filter((row) => row.parentTaskId === task.id && !isConversation(row))
  if (children.length === 0) {
    const row = checked.find((item) => item.taskId === task.id)
    const unknown = row?.blocked === "unknown"
    if (row?.blocked && !unknown) return askBusy([`${title} · ${WHY[row.blocked]()}`, ...notes])
    if (!row?.lost && !unknown) return attempt()
    return dialog.set(
      <ConfirmDialog
        title={t("menu.archiveAskOne")}
        body={[...(unknown ? [`${title} · ${WHY.unknown()}`] : []), ...notes].join("\n\n")}
        confirmLabel={tc("tasks", "menu.archive")}
        tone={row?.lost || unknown ? "danger" : "primary"}
        onConfirm={() => run({})}
        escalate={busyEscalate(() => ({}))}
      />,
    )
  }
  const all = t("menu.archiveAll", { count: going.length })
  const own = stopNotes(
    going.filter((row) => row.id === task.id || (row.parentTaskId === task.id && isConversation(row))),
    checked,
  )
  dialog.set(
    <ConfirmDialog
      title={tc("tasks", "confirm.childrenTitle", { title, count: String(children.length) })}
      body={[
        tc("tasks", "confirm.archiveChildrenBody"),
        ...own,
        ...(notes.length > 0 ? [`${all}\n${notes.join("\n")}`] : []),
        ...(busy.length > 0 ? [`${t("menu.archiveStillBusy")}\n${named(busy)}`] : []),
      ].join("\n\n")}
      confirmLabel={tc("tasks", "confirm.childrenPromote")}
      tone="primary"
      onConfirm={() => run({ promote: true })}
      secondary={{ label: all, onConfirm: () => run({}) }}
      escalate={busyEscalate((secondary) => (secondary ? {} : { promote: true }))}
    />,
  )
}
