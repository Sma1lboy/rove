import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { type ReactNode, useState } from "react"
import { loadSessionModel, useKnownEngines, useSessionModel } from "../bots/bot-model.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { offeredEngines } from "../new-session/new-session.ts"
import { useStore } from "../store.ts"
import { useEngineTab } from "../transcript/screen-chat.ts"
import { dialog, openNewSessionFrom, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { HINT } from "../ui/controls/text.ts"
import { EnginePanel } from "./engine-panel.tsx"
import { panelRows } from "./engine-rows.ts"
import { setLabel, setPins, useEngineSets } from "./engine-set.ts"
import { formatModelLabel } from "./model-name.ts"

type When = "after-turn" | "now"
type Applied = "now" | "after-turn" | "next-start"

const DONE: Record<Applied, string> = {
  now: "enginePick.doneNow",
  "after-turn": "enginePick.doneQueued",
  "next-start": "enginePick.doneNext",
}

const FAILED: Record<string, string> = {
  ENGINE_DRAFT: "enginePick.failDraft",
  COMMANDS_RUNNING: "enginePick.failCommands",
  CANNOT_RESUME: "enginePick.failResume",
  RESTART_FAILED: "enginePick.failRestart",
  TASK_BUSY: "enginePick.failBusy",
}

const whyFailed = (err: unknown): string => {
  const copy = err instanceof BridgeRequestError ? FAILED[err.code] : undefined
  return copy ? t(copy) : requestErrorText(err)
}

export function useSessionPick(model: AppModel, taskId: string, tabId: string) {
  const task = useRow(model, taskId)
  const tab = useStore(model.tabs)[taskId]?.find((row) => row.id === tabId)
  const known = useKnownEngines(model)
  const kind = task?.tabStatus?.[tabId]?.kind
  const now = useSessionModel(model, taskId, tabId, `${task?.engine?.id ?? ""}|${task?.model ?? ""}|${kind ?? ""}`)
  const engine = now?.engine ?? task?.engine?.id ?? ""
  const row = known.find((e) => e.id === engine)
  const model_ = now?.model ?? task?.model ?? ""
  return {
    engine,
    row,
    engines: offeredEngines(known, engine),
    start: { engine, model: now?.pinned ?? "", effort: now?.effort ?? "" },
    seen: now?.source === "history" ? formatModelLabel(engine, now.model ?? "", row?.models ?? []) : undefined,
    label: [
      row?.name ?? task?.engine?.name ?? engine,
      model_ ? formatModelLabel(engine, model_, row?.models ?? []) : "",
      now?.effort ?? "",
    ]
      .filter(Boolean)
      .join(" · "),
    alive: tab !== undefined && tab.alive !== false && tab.engineAlive !== false,
    working: kind === "running" || kind === "needs-input",
  }
}

export function SessionEngine(props: {
  model: AppModel
  taskId: string
  tabId: string
  onDone: () => void
  children: (body: ReactNode, foot: ReactNode) => ReactNode
}) {
  const { model, taskId, tabId } = props
  const { engine, engines, start, seen, alive, working } = useSessionPick(model, taskId, tabId)
  const [picked, setPicked] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const at = picked ?? engine
  const sets = useEngineSets(engines, at, start)
  const { set } = sets
  const target = engines.find((e) => e.id === at)
  const name = target?.name ?? at
  const other = at !== engine
  const changed = other || set.model !== start.model || set.effort !== start.effort
  const label = setLabel(target, set, name)

  const run = async (go: () => Promise<Applied>) => {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      const applied = await go()
      sets.keep()
      toast(t(DONE[applied], { pick: label }))
      void loadSessionModel(model, taskId, tabId)
      props.onDone()
    } catch (err) {
      setError(whyFailed(err))
      setAsking(false)
    } finally {
      setBusy(false)
    }
  }
  const apply = (when: When) =>
    run(async () => {
      const { applied } = await model.client.request<{ applied: Applied }>("tab.setEngine", {
        taskId,
        tabId,
        ...(set.model === start.model ? {} : { model: set.model }),
        ...(set.effort === start.effort ? {} : { effort: set.effort }),
        when,
      })
      return applied
    })
  const atNextStart = () =>
    run(async () => {
      await model.client.request("task.setEngine", { taskId, engine: at, model: set.model, effort: set.effort })
      return "next-start"
    })
  const elsewhere = () => {
    sets.keep()
    props.onDone()
    openNewSessionFrom({ handoff: { taskId, tabId }, engine: at, pins: setPins(set) })
  }
  const primary = () => {
    if (!changed || busy || asking) return
    if (other) elsewhere()
    else void apply("after-turn")
  }

  const note = other
    ? t("enginePick.elsewhereNote", { engine: name })
    : !alive
      ? t("enginePick.startNote")
      : asking
        ? t("enginePick.nowAsk")
        : [
            working ? t("enginePick.working") : "",
            t("enginePick.restartNote"),
            target?.readsDraft === false ? t("enginePick.draftNote") : "",
          ]
            .filter(Boolean)
            .join(" ")
  const main = (copy: string, go: () => void) => (
    <Button tone="primary" disabled={!changed || busy} onClick={go}>
      {t(busy ? "enginePick.restarting" : copy, { engine: name })}
    </Button>
  )
  const actions = other ? (
    <>
      {tabId === "tab-1" && (
        <Button variant="link" disabled={busy} onClick={() => void atNextStart()}>
          {t("enginePick.nextStart", { engine: name })}
        </Button>
      )}
      {main("enginePick.elsewhere", elsewhere)}
    </>
  ) : asking && working ? (
    <>
      <Button variant="link" disabled={busy} onClick={() => setAsking(false)}>
        {t("dialog.cancel")}
      </Button>
      <Button tone="danger" disabled={busy} onClick={() => void apply("now")}>
        {t(busy ? "enginePick.restarting" : "enginePick.nowConfirm")}
      </Button>
    </>
  ) : working && alive ? (
    <>
      <Button variant="link" disabled={!changed || busy} onClick={() => setAsking(true)}>
        {t("enginePick.now")}
      </Button>
      {main("enginePick.afterTurn", primary)}
    </>
  ) : (
    main(alive ? "enginePick.apply" : "enginePick.startApply", primary)
  )
  return props.children(
    <EnginePanel
      engines={panelRows(engines)}
      sets={sets}
      onEngine={(id) => {
        setAsking(false)
        setPicked(id)
      }}
      defaultNote={seen}
      autoFocus
      onEnter={primary}
    />,
    <>
      <p className={`${HINT} m-0 min-h-[2lh]`}>{note}</p>
      <ErrorLine>{error}</ErrorLine>
      <div className={ACTIONS}>{actions}</div>
    </>,
  )
}

function SessionEngineDialog({ model, taskId }: { model: AppModel; taskId: string }) {
  const tabId = useEngineTab(model, taskId) ?? "tab-1"
  return (
    <DialogShell title={t("enginePick.title")} wide keeps>
      <SessionEngine model={model} taskId={taskId} tabId={tabId} onDone={() => dialog.set(null)}>
        {(body, foot) => (
          <div className={DIALOG_BODY}>
            {body}
            {foot}
          </div>
        )}
      </SessionEngine>
    </DialogShell>
  )
}

export function openChangeEngine(model: AppModel, taskId: string): void {
  dialog.set(<SessionEngineDialog model={model} taskId={taskId} />)
}
