import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, tuiCopy, useLocale } from "../i18n/index.ts"
import { recall, requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import type { RemoteRepo } from "../new-session/new-session-remote.ts"
import { enterWorkspace } from "../shell/layout.ts"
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
import { AddMachine, ConnectSteps, useConnect } from "./machine-connect.tsx"
import { RemoveMachine, RenameMachine } from "./machine-manage.tsx"
import { groupByState, reasonKey, tasksOfMachine } from "./machines-overview.ts"
import { type MachineRow, e2bReady, machineLabel, useMachines } from "./machines-view.tsx"

export function openMachines(model: AppModel, onStart?: (alias: string) => void): void {
  dialog.set(<MachinesDialog model={model} onStart={onStart} />)
}

interface ReposReply {
  readonly repos: readonly RemoteRepo[]
  readonly reason?: string
  readonly message?: string
}

function TaskList({ model, tasks }: { model: AppModel; tasks: readonly TaskRow[] }) {
  const open = (task: TaskRow) => {
    closeDialog()
    model.select(task.id)
    enterWorkspace()
  }
  return groupByState(tasks).map((group) => (
    <div key={group.state}>
      <p className={`${MC_GROUP} m-0`}>{t(`rail.state.${group.state}`)}</p>
      {group.tasks.map((task) => (
        <Button
          key={task.id}
          variant="row"
          className={`${MC_ITEM} w-full rounded-sm py-0.5 hover:bg-hover`}
          onClick={() => open(task)}
        >
          <span className={MC_ITEM_TITLE}>{task.label}</span>
          <span className={MC_ITEM_META}>{task.branch}</span>
        </Button>
      ))}
    </div>
  ))
}

function RepoList({ model, alias }: { model: AppModel; alias: string }) {
  const read = useRemembered<ReposReply>(model, "machines.repos", { machine: alias })
  const reply = read.value
  if (read.failed) return <p className={MC_NOTE}>{t("machines.reposFailed", { message: read.error ?? "" })}</p>
  if (!reply) return <Pending rows={2} row="h-5" className="pl-2" />
  if (reply.reason) {
    return <p className={MC_NOTE}>{t("machines.reposFailed", { message: reply.message ?? reply.reason })}</p>
  }
  if (reply.repos.length === 0) return <p className={MC_NOTE}>{t("machines.noRepos")}</p>
  return (
    <Stale stale={read.stale} className="flex flex-col gap-1">
      {reply.repos.map((repo) => (
        <div key={repo.id} className={MC_ITEM}>
          <span className={MC_ITEM_TITLE}>{repo.id}</span>
          <span className={MC_ITEM_META} title={repo.primary ?? repo.checkouts[0]}>
            {repo.primary ?? repo.checkouts[0] ?? ""}
          </span>
        </div>
      ))}
    </Stale>
  )
}

type UpdateReply =
  | { ok: true; result: { from: string | null; to: string | null; changed: boolean } }
  | { ok: false; message: string }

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
  const connect = useConnect(model)
  const [managing, setManaging] = useState<"rename" | "remove" | null>(null)
  const name = row.hostLabel || row.alias
  const checkable = row.address !== undefined && (row.state === "offline" || row.state === "unsupported")
  const connected = connect.state?.step?.step === "added"
  const [shown, setShown] = useState<"tasks" | "repos" | null>(null)
  const online = row.state === "online"
  const key = reasonKey(row.reason)
  const counts = groupByState(tasks).map((group) => `${group.tasks.length} ${t(`rail.state.${group.state}`)}`)
  const toggle = (view: "tasks" | "repos") => setShown(shown === view ? null : view)
  const [update, setUpdate] = useState<{ busy: boolean; note?: string }>({ busy: false })
  const [closing, setClosing] = useState<"ask" | "busy" | null>(null)
  const closeSandbox = () => {
    setClosing("busy")
    model.client.request("machines.sandboxClose", { machine: row.alias }).then(
      () => void requestRemembered(model, "machines.list").catch(() => {}),
      (err: unknown) => {
        setClosing(null)
        setUpdate({ busy: false, note: t("machines.closeFailed", { message: errText(err) }) })
      },
    )
  }
  const runUpdate = () => {
    setUpdate({ busy: true })
    model.client.request<UpdateReply>("machines.update", { machine: row.alias }).then(
      (out) =>
        setUpdate({
          busy: false,
          note: !out.ok
            ? t("machines.updateFailed", { message: out.message })
            : t(out.result.changed ? "machines.updated" : "machines.upToDate", {
                from: out.result.from ?? "?",
                to: out.result.to ?? "?",
              }),
        }),
      (err: unknown) =>
        setUpdate({
          busy: false,
          note: t("machines.updateFailed", { message: err instanceof Error ? err.message : String(err) }),
        }),
    )
  }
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
            <Button hit="tight" disabled={update.busy} onClick={runUpdate}>
              {t("machines.update", { machine: name })}
            </Button>
          )}
          {checkable && (!connect.state || connected) && (
            <Button hit="tight" onClick={() => connect.start(row.address ?? name, { machine: row.alias })}>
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
            onConfirm={closeSandbox}
          />
        )}
        {shown === "tasks" && <TaskList model={model} tasks={tasks} />}
        {shown === "repos" && <RepoList model={model} alias={row.alias} />}
      </section>
    </Arrive>
  )
}

const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function NewSandbox({ model }: { model: AppModel }) {
  const [state, setState] = useState<{ busy: boolean; note?: string }>({ busy: false })
  const e2b = e2bReady(model)
  if (!e2b) return null
  const open = () => {
    setState({ busy: true, note: t("machines.openingSandbox") })
    model.client.request("machines.sandboxNew", { provider: "e2b" }).then(
      () => {
        setState({ busy: false })
        void requestRemembered(model, "machines.list").catch(() => {})
      },
      (err: unknown) => setState({ busy: false, note: t("machines.sandboxFailed", { message: errText(err) }) }),
    )
  }
  return (
    <section className={machineSection(false)}>
      <div className={MC_ACTIONS}>
        <Button hit="tight" disabled={state.busy} onClick={open}>
          {t("machines.newSandbox")}
        </Button>
      </div>
      {state.note && <p className={MC_NOTE}>{state.note}</p>}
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
  const listed = known.value !== undefined
  const settled = useRef(false)
  useEffect(() => {
    settled.current = listed
  }, [listed])
  const start = (alias: string) => {
    closeDialog()
    onStart(alias)
  }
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
