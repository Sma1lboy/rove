import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, tuiCopy, useLocale } from "../i18n/index.ts"
import { recall } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { enterWorkspace, useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { startNewTask } from "../ui.ts"
import { closeDialog, dialog } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import {
  MC,
  MC_ACTIONS,
  MC_GROUP,
  MC_HEAD,
  MC_ITEM,
  MC_ITEM_META,
  MC_ITEM_TITLE,
  MC_NAME,
  MC_NOTE,
  machineSection,
} from "../ui/pages/machines.ts"
import { TONE } from "../ui/status/tone.ts"
import { AddMachine, ConnectSteps } from "./machine-connect.tsx"
import { RemoveMachine, RenameMachine } from "./machine-manage.tsx"
import { RepoList } from "./machine-repos.tsx"
import { useMachineWork, useSandbox } from "./machine-work.ts"
import { groupByState, reasonKey, tasksOfMachine } from "./machines-overview.ts"
import { MachinesPhone } from "./machines-phone.tsx"
import { type MachineRow, e2bReady, machineLabel, useMachines } from "./machines-view.tsx"

export function openMachines(model: AppModel, onStart?: (alias: string) => void): void {
  dialog.set(<MachinesDialog model={model} onStart={onStart} />)
}

function openTask(model: AppModel, task: TaskRow): void {
  closeDialog()
  model.select(task.id)
  enterWorkspace()
}

function TaskList({ model, tasks }: { model: AppModel; tasks: readonly TaskRow[] }) {
  return groupByState(tasks).map((group) => (
    <div key={group.state}>
      <p className={`${MC_GROUP} m-0`}>{t(`rail.state.${group.state}`)}</p>
      {group.tasks.map((task) => (
        <Button
          key={task.id}
          variant="row"
          className={`${MC_ITEM} w-full rounded-item py-0.5 hover:bg-hover`}
          onClick={() => openTask(model, task)}
        >
          <span className={MC_ITEM_TITLE}>{task.label}</span>
          <span className={MC_ITEM_META}>{task.branch}</span>
        </Button>
      ))}
    </div>
  ))
}

function Machine(props: {
  model: AppModel
  row: MachineRow
  tasks: readonly TaskRow[]
  words: ReturnType<typeof tuiCopy<"tasks">>["machine"]
  first: boolean
  fresh: boolean
  onStart: (alias: string) => void
}) {
  const { model, row, tasks, words } = props
  const [fresh] = useState(props.fresh)
  const work = useMachineWork(model, row)
  const { name, connect, connected, update, closing, setClosing } = work
  const [managing, setManaging] = useState<"rename" | "remove" | null>(null)
  const [shown, setShown] = useState<"tasks" | "repos" | null>(null)
  const online = row.state === "online"
  const key = reasonKey(row.reason)
  const counts = groupByState(tasks).map((group) => `${group.tasks.length} ${t(`rail.state.${group.state}`)}`)
  const toggle = (view: "tasks" | "repos") => setShown(shown === view ? null : view)
  return (
    <Arrive fresh={fresh} leave={() => true}>
      <section className={machineSection(props.first)}>
        <div className={MC_HEAD}>
          <span className={`${MC_NAME} ${online ? "" : TONE.warning}`}>{machineLabel(row, words)}</span>
          <span className="text-muted-foreground">
            {counts.length > 0 ? counts.join(" · ") : t("machines.noTasks")}
          </span>
          {row.address && row.address !== name && (
            <span className="text-subtle-foreground wrap-anywhere">{row.address}</span>
          )}
        </div>
        {key && <p className={MC_NOTE}>{t(key)}</p>}
        {row.state === "mismatch" && row.version && !row.behind && (
          <p className={MC_NOTE}>{t("machines.hubOlder", { machine: name })}</p>
        )}
        {row.closeFailed && (
          <p className={`${MC_NOTE} ${TONE.warning}`}>{t("machines.closeStuck", { message: row.closeFailed })}</p>
        )}
        {(update.busy || update.note) && (
          <p className={MC_NOTE}>{update.busy ? t("machines.updating", { machine: name }) : update.note}</p>
        )}
        <div className={MC_ACTIONS}>
          {row.behind && !row.sandbox && (
            <Button hit="tight" disabled={update.busy} onClick={work.runUpdate}>
              {t("machines.update", { machine: name })}
            </Button>
          )}
          {work.checkable && (
            <Button hit="tight" onClick={work.check}>
              {t("machines.checkAgain")}
            </Button>
          )}
          {online && (
            <Button hit="tight" onClick={() => props.onStart(row.alias)}>
              {t("machines.newHere")}
            </Button>
          )}
          {tasks.length > 0 && (
            <Button hit="tight" aria-expanded={shown === "tasks"} onClick={() => toggle("tasks")}>
              {shown === "tasks" ? t("machines.hide") : t("machines.tasks")}
            </Button>
          )}
          {online && (
            <Button hit="tight" aria-expanded={shown === "repos"} onClick={() => toggle("repos")}>
              {shown === "repos" ? t("machines.hide") : t("machines.repos")}
            </Button>
          )}
          {row.sandbox && closing !== "ask" && (
            <Button hit="tight" disabled={closing === "busy"} onClick={() => setClosing("ask")}>
              {t("machines.closeSandbox")}
            </Button>
          )}
          {!row.sandbox && (
            <>
              <Button hit="tight" aria-expanded={managing === "rename"} onClick={() => setManaging("rename")}>
                {t("machines.rename")}
              </Button>
              <Button hit="tight" aria-expanded={managing === "remove"} onClick={() => setManaging("remove")}>
                {t("machines.remove")}
              </Button>
            </>
          )}
        </div>
        {!online && !connected && <ConnectSteps connect={connect} onStart={props.onStart} />}
        {managing === "rename" && <RenameMachine model={model} row={row} onClose={() => setManaging(null)} />}
        {managing === "remove" && (
          <RemoveMachine model={model} row={row} tasks={tasks} onClose={() => setManaging(null)} />
        )}
        {closing === "ask" && (
          <ConfirmInline
            body={t("machines.closeSandboxBody")}
            action={t("machines.closeSandboxYes")}
            onCancel={() => setClosing(null)}
            onConfirm={work.closeSandbox}
          />
        )}
        {shown === "tasks" && <TaskList model={model} tasks={tasks} />}
        {shown === "repos" && <RepoList model={model} alias={row.alias} />}
      </section>
    </Arrive>
  )
}

function NewSandbox({ model }: { model: AppModel }) {
  const sandbox = useSandbox(model)
  if (!e2bReady(model)) return null
  return (
    <section className={machineSection(false)}>
      <div className={MC_ACTIONS}>
        <Button hit="tight" disabled={sandbox.busy} onClick={sandbox.open}>
          {t("machines.newSandbox")}
        </Button>
      </div>
      {sandbox.note && <p className={MC_NOTE}>{sandbox.note}</p>}
    </section>
  )
}

export function MachinesDialog({
  model,
  onStart = (alias) => startNewTask(undefined, alias),
}: { model: AppModel; onStart?: ((alias: string) => void) | undefined }) {
  useLocale()
  const machines = useMachines(model)
  const known = recall(model, "machines.list")
  const remote = useStore(model.remote)
  const local = useStore(model.tasks)?.tasks ?? []
  const words = tuiCopy("tasks").machine
  const phone = useNarrow()
  const listed = known.value !== undefined
  const settled = useRef(false)
  useEffect(() => {
    settled.current = listed
  }, [listed])
  const start = (alias: string) => {
    closeDialog()
    onStart(alias)
  }
  if (phone)
    return (
      <DialogShell title={t("machines.title")} wide>
        <div className={DIALOG_BODY}>
          {listed ? (
            <Stale stale={known.kept}>
              <MachinesPhone
                model={model}
                machines={machines}
                tasks={[...remote, ...local]}
                words={words}
                settled={settled.current}
                onStart={start}
                onOpen={(task) => openTask(model, task)}
              />
            </Stale>
          ) : (
            <Pending rows={2} row="h-13" />
          )}
        </div>
      </DialogShell>
    )
  return (
    <DialogShell title={t("machines.title")} wide>
      <div className={`${DIALOG_BODY} ${MC}`}>
        {!listed ? (
          <Pending rows={2} row="h-10" />
        ) : (
          <Stale stale={known.kept} className="flex flex-col">
            {machines.length === 0 && <p className={`${MC_NOTE} pb-2.5`}>{t("machines.none")}</p>}
            {machines.map((row, i) => (
              <Machine
                key={row.alias}
                model={model}
                row={row}
                tasks={tasksOfMachine([...remote, ...local], row.alias)}
                words={words}
                first={i === 0}
                fresh={settled.current}
                onStart={start}
              />
            ))}
          </Stale>
        )}
        {listed && <AddMachine model={model} first={machines.length === 0} onStart={start} />}
        <NewSandbox model={model} />
      </div>
    </DialogShell>
  )
}
