import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, tuiCopy, useLocale } from "../i18n/index.ts"
import { recall } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { enterWorkspace, useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { type MenuItem, closeDialog, dialog, startNewTask } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import {
  MC,
  MC_ADD,
  MC_ADDS,
  MC_GROUP,
  MC_HEAD,
  MC_ITEM,
  MC_ITEM_META,
  MC_ITEM_TITLE,
  MC_NAME,
  MC_NOTE,
  MC_ROW,
  MC_SECTION,
  MC_UNDER,
} from "../ui/pages/machines.ts"
import { TONE } from "../ui/status/tone.ts"
import { AddMachine, ConnectSteps } from "./machine-connect.tsx"
import { RemoveMachine, RenameMachine } from "./machine-manage.tsx"
import { RepoList } from "./machine-repos.tsx"
import { useMachineWork, useSandbox } from "./machine-work.ts"
import { groupByState, reasonKey, tasksOfMachine } from "./machines-overview.ts"
import { MachinesPhone } from "./machines-phone.tsx"
import { type MachineRow, machineLabel, sandboxReady, stoppedNote, useMachines } from "./machines-view.tsx"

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
  const stopped = stoppedNote(row)
  const counts = groupByState(tasks).map((group) => `${group.tasks.length} ${t(`rail.state.${group.state}`)}`)
  const toggle = (view: "tasks" | "repos") => setShown(shown === view ? null : view)
  const more: MenuItem[] = [
    ...(online
      ? [{ label: shown === "repos" ? t("machines.hideRepos") : t("machines.repos"), run: () => toggle("repos") }]
      : []),
    ...(row.sandbox
      ? closing
        ? []
        : [{ label: t("machines.closeSandbox"), danger: true, run: () => setClosing("ask") }]
      : [
          { label: t("machines.rename"), run: () => setManaging("rename") },
          { label: t("machines.remove"), danger: true, run: () => setManaging("remove") },
        ]),
  ]
  return (
    <Arrive fresh={fresh} leave={() => true}>
      <section className={MC_SECTION}>
        <div className={MC_ROW} data-machine-row={row.alias}>
          <Icon name={row.sandbox ? "cloud" : "device-desktop"} className="flex-none text-subtle-foreground" />
          <span className={`${MC_HEAD} min-w-0 flex-1`}>
            <span className={`${MC_NAME} ${online ? "" : TONE.warning}`}>{machineLabel(row, words)}</span>
            {tasks.length > 0 ? (
              <Button variant="link" aria-expanded={shown === "tasks"} onClick={() => toggle("tasks")}>
                {counts.join(" · ")}
              </Button>
            ) : (
              <span className="text-muted-foreground">{t("machines.noTasks")}</span>
            )}
            {row.address && row.address !== name && (
              <span className="text-subtle-foreground wrap-anywhere">{row.address}</span>
            )}
          </span>
          {row.behind && !row.sandbox && (
            <Button
              variant="link"
              className="flex-none"
              disabled={update.busy}
              title={t("machines.update", { machine: name })}
              onClick={work.runUpdate}
            >
              {t("machines.updateShort")}
            </Button>
          )}
          {work.checkable && (
            <Button variant="link" className="flex-none" onClick={work.check}>
              {t(work.checkLabel)}
            </Button>
          )}
          {online && (
            <Button
              variant="icon"
              title={t("machines.newHere")}
              aria-label={t("machines.newHere")}
              onClick={() => props.onStart(row.alias)}
            >
              <Icon name="edit-box" />
            </Button>
          )}
          <MoreButton label={t("machines.more", { machine: name })} items={more} data-machine-more={row.alias} />
        </div>
        <div className={MC_UNDER}>
          {key && <p className={MC_NOTE}>{t(key)}</p>}
          {stopped && !work.starting.busy && <p className={MC_NOTE}>{stopped}</p>}
          {row.state === "mismatch" && row.version && !row.behind && (
            <p className={MC_NOTE}>{t("machines.hubOlder", { machine: name })}</p>
          )}
          {row.closeFailed && (
            <p className={`${MC_NOTE} ${TONE.warning}`}>
              {t(row.sandboxProvider === "daytona" ? "machines.closeStuckDaytona" : "machines.closeStuck", {
                message: row.closeFailed,
              })}
            </p>
          )}
          {row.state !== "online" && work.starting.note && <p className={MC_NOTE}>{work.starting.note}</p>}
          {(update.busy || update.note) && (
            <p className={MC_NOTE}>{update.busy ? t("machines.updating", { machine: name }) : update.note}</p>
          )}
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
        </div>
      </section>
    </Arrive>
  )
}

function NewSandbox({ model, provider }: { model: AppModel; provider: "e2b" | "daytona" }) {
  const sandbox = useSandbox(model, provider)
  if (!sandboxReady(model, provider)) return null
  return (
    <section className={MC_SECTION}>
      <Button variant="row" className={MC_ADD} disabled={sandbox.busy} onClick={sandbox.open}>
        <Icon name="cloud" />
        {t(provider === "daytona" ? "machines.newSandboxDaytona" : "machines.newSandbox")}
      </Button>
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
            {machines.length === 0 && <p className={`${MC_NOTE} pb-2`}>{t("machines.none")}</p>}
            {machines.map((row) => (
              <Machine
                key={row.alias}
                model={model}
                row={row}
                tasks={tasksOfMachine([...remote, ...local], row.alias)}
                words={words}
                fresh={settled.current}
                onStart={start}
              />
            ))}
          </Stale>
        )}
        <div className={machines.length > 0 ? MC_ADDS : "flex flex-col"}>
          {listed && <AddMachine model={model} first={machines.length === 0} onStart={start} />}
          <NewSandbox model={model} provider="e2b" />
          <NewSandbox model={model} provider="daytona" />
        </div>
      </div>
    </DialogShell>
  )
}
