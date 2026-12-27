import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive, Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneChevron, PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useEffect, useId, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t, type tuiCopy } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { FIELD_LABEL } from "../ui/controls/form.ts"
import { MCP_FORM, MCP_SUB, MC_ITEM_META, MC_NOTE } from "../ui/pages/machines.ts"
import { BusyDots } from "../ui/status/status-dots.tsx"
import { TONE } from "../ui/status/tone.ts"
import { useAddMachine } from "./machine-connect.tsx"
import { ActionRow, ConnectPhone, Grow, RenameRow, RowNote } from "./machine-rows-phone.tsx"
import { type MachineDoes, MachineSheet } from "./machine-sheet-phone.tsx"
import { useMachineWork, useRemoval, useSandbox } from "./machine-work.ts"
import { groupByState, reasonKey, tasksOfMachine } from "./machines-overview.ts"
import { type MachineRow, machineStatus, sandboxReady, stoppedNote } from "./machines-view.tsx"

type Words = ReturnType<typeof tuiCopy<"tasks">>["machine"]
type Asking = "rename" | "remove" | "close" | null

function MachinePhone(props: {
  model: AppModel
  row: MachineRow
  tasks: readonly TaskRow[]
  words: Words
  fresh: boolean
  onStart: (alias: string) => void
  onOpen: (task: TaskRow) => void
}) {
  const { model, row, tasks } = props
  const [fresh] = useState(props.fresh)
  const settled = useRef(false)
  useEffect(() => {
    settled.current = true
  }, [])
  const [sheet, setSheet] = useState(false)
  const [asking, setAsking] = useState<Asking>(null)
  const work = useMachineWork(model, row)
  const removal = useRemoval(model, row, tasks, () => setAsking(null))
  const { name, connect, connected, update } = work
  const online = row.state === "online"
  const checking = !online && !connected && connect.state !== null
  const busy = update.busy || removal.busy || work.closing === "busy" || work.starting.busy
  const status = machineStatus(row, props.words)
  const counts = groupByState(tasks).map((group) => `${group.tasks.length} ${t(`rail.state.${group.state}`)}`)
  const sub = [counts.length > 0 ? counts.join(" · ") : t("machines.noTasks"), row.address !== name && row.address]
    .filter(Boolean)
    .join(" · ")
  const reason = checking ? null : reasonKey(row.reason)
  const stopped = stoppedNote(row)
  const does: MachineDoes = {
    start: () => props.onStart(row.alias),
    open: props.onOpen,
    check: work.checkable ? work.check : undefined,
    checkLabel: work.checkLabel,
    update: row.behind && !row.sandbox && !update.busy ? work.runUpdate : undefined,
    rename: row.sandbox ? undefined : () => setAsking("rename"),
    remove: row.sandbox || removal.busy ? undefined : () => setAsking("remove"),
    closeSandbox: row.sandbox && work.closing !== "busy" ? () => setAsking("close") : undefined,
  }
  const moves = settled.current
  return (
    <Arrive fresh={fresh} leave={() => true}>
      <PhoneStatusRow
        data-machine={row.alias}
        aria-haspopup="dialog"
        mark={<Icon name={row.sandbox ? "cloud" : "device-desktop"} size="lg" className="text-muted-foreground" />}
        title={name}
        line2={<span className={MCP_SUB}>{sub}</span>}
        status={
          <>
            {busy ? (
              <BusyDots />
            ) : (
              <Swap on={status} className={`font-sans text-meta ${online ? "text-muted-foreground" : TONE.warning}`}>
                {status}
              </Swap>
            )}
            <PhoneChevron />
          </>
        }
        onClick={() => setSheet(true)}
      />
      {reason && (
        <RowNote key={reason} fresh={moves}>
          {t(reason)}
        </RowNote>
      )}
      {stopped && !work.starting.busy && <RowNote fresh={moves}>{stopped}</RowNote>}
      {row.state === "mismatch" && row.version && !row.behind && (
        <RowNote fresh={moves}>{t("machines.hubOlder", { machine: name })}</RowNote>
      )}
      {row.closeFailed && (
        <RowNote fresh={moves} tone={TONE.warning}>
          {t(row.sandboxProvider === "daytona" ? "machines.closeStuckDaytona" : "machines.closeStuck", {
            message: row.closeFailed,
          })}
        </RowNote>
      )}
      {!online && work.starting.note && <RowNote key={work.starting.note}>{work.starting.note}</RowNote>}
      {(update.busy || update.note) && (
        <RowNote key={update.busy ? "updating" : "updated"}>
          {update.busy ? t("machines.updating", { machine: name }) : update.note}
        </RowNote>
      )}
      {removal.error && <RowNote tone={TONE.attention}>{removal.error}</RowNote>}
      {work.checkable && (
        <Grow fresh={moves}>
          <ActionRow tone="accent" onClick={work.check}>
            {t(work.checkLabel)}
          </ActionRow>
        </Grow>
      )}
      <ConnectPhone connect={connect} hidden={!checking} onStart={props.onStart} />
      {asking === "rename" && <RenameRow model={model} row={row} onClose={() => setAsking(null)} />}
      {asking === "remove" && (
        <ConfirmInline
          title={removal.title}
          body={removal.body}
          action={t("machines.removeYes")}
          onCancel={() => setAsking(null)}
          onConfirm={() => void removal.remove()}
        />
      )}
      {asking === "close" && (
        <ConfirmInline
          body={t("machines.closeSandboxBody")}
          action={t("machines.closeSandboxYes")}
          onCancel={() => setAsking(null)}
          onConfirm={work.closeSandbox}
        />
      )}
      {sheet && (
        <MachineSheet
          model={model}
          row={row}
          name={name}
          sub={[!online && row.version && `v${row.version}`, status, sub].filter(Boolean).join(" · ")}
          tasks={tasks}
          does={does}
          onClose={() => setSheet(false)}
        />
      )}
    </Arrive>
  )
}

function AddPhone(props: { model: AppModel; first: boolean; onStart: (alias: string) => void }) {
  const [open, setOpen] = useState(props.first)
  const [seen, setSeen] = useState(props.first)
  const { address, typed, connect, start, type, offered } = useAddMachine(props.model, seen)
  const id = useId()
  const idle = !connect.state
  const go = () => {
    if (typed && !connect.busy) start(typed)
  }
  return (
    <div>
      <PhoneStatusRow
        aria-expanded={open}
        mark={<Icon name="add" size="lg" className="text-primary" />}
        title={t("machines.add")}
        line2={null}
        status={<Chevron right={!open} className="text-subtle-foreground" />}
        onClick={() => {
          setSeen(true)
          setOpen(!open)
        }}
      />
      <Fold open={open}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            go()
          }}
        >
          <div className={MCP_FORM}>
            <label className={FIELD_LABEL} htmlFor={id}>
              {t("machines.address")}
            </label>
            <input
              id={id}
              className={INPUT}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="email"
              enterKeyHint="go"
              maxLength={300}
              placeholder="me@studio.local"
              value={address}
              disabled={connect.busy}
              onChange={(e) => type(e.target.value)}
            />
            <p className={MC_NOTE}>{codeText(t("machines.addressHint"))}</p>
          </div>
          <Fold open={idle}>
            <ActionRow tone="accent" disabled={!typed} onClick={go}>
              {t("machines.connect")}
            </ActionRow>
            {offered.length > 0 && (
              <div className="px-2 pb-2">
                <p className={`${FIELD_LABEL} px-2 pb-1`}>{codeText(t("machines.fromSshConfig"))}</p>
                {offered.map(({ host, address: at }) => (
                  <SheetRow key={host} onClick={() => start(host)}>
                    <span className="min-w-0 flex-1 truncate">{host}</span>
                    {at && at !== host && <span className={`${MC_ITEM_META} text-meta`}>{at}</span>}
                  </SheetRow>
                ))}
              </div>
            )}
          </Fold>
        </form>
        <ConnectPhone connect={connect} onStart={props.onStart} />
      </Fold>
    </div>
  )
}

function SandboxPhone({ model, provider }: { model: AppModel; provider: "e2b" | "daytona" }) {
  const { busy, note, open } = useSandbox(model, provider)
  if (!sandboxReady(model, provider)) return null
  return (
    <div>
      <PhoneStatusRow
        disabled={busy}
        mark={<Icon name="cloud" size="lg" className="text-primary" />}
        title={t(provider === "daytona" ? "machines.newSandboxDaytona" : "machines.newSandbox")}
        line2={null}
        status={busy && <BusyDots />}
        onClick={open}
      />
      {note && <RowNote key={busy ? "busy" : "failed"}>{note}</RowNote>}
    </div>
  )
}

export function MachinesPhone(props: {
  model: AppModel
  machines: readonly MachineRow[]
  tasks: readonly TaskRow[]
  words: Words
  settled: boolean
  onStart: (alias: string) => void
  onOpen: (task: TaskRow) => void
}) {
  const { model, machines } = props
  return (
    <div className="flex flex-col gap-4">
      <div>
        {machines.length === 0 && (
          <Grow fresh={props.settled}>
            <p className={`${MC_NOTE} font-sans text-meta`}>{t("machines.none")}</p>
          </Grow>
        )}
        <PhoneGroup inset>
          {machines.map((row) => (
            <MachinePhone
              key={row.alias}
              model={model}
              row={row}
              tasks={tasksOfMachine(props.tasks, row.alias)}
              words={props.words}
              fresh={props.settled}
              onStart={props.onStart}
              onOpen={props.onOpen}
            />
          ))}
        </PhoneGroup>
      </div>
      <PhoneGroup inset>
        <AddPhone model={model} first={machines.length === 0} onStart={props.onStart} />
        <SandboxPhone model={model} provider="e2b" />
        <SandboxPhone model={model} provider="daytona" />
      </PhoneGroup>
    </div>
  )
}
