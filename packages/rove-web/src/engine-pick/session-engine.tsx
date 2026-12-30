import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, ACTIONS_STACK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import { loadSessionModel, useKnownEngines, useSessionModel } from "../bots/bot-model.ts"
import { t } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { offeredEngines } from "../new-session/new-session.ts"
import { useStore } from "../store.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { useEngineTab } from "../transcript/screen-chat.ts"
import { dialog, openNewSessionFrom, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { HINT } from "../ui/controls/text.ts"
import { EngineMenu } from "./engine-menu.tsx"
import { panelRows } from "./engine-rows.ts"
import { type EnginePins, rememberSet, setLabel, setPins, useEngineSets } from "./engine-set.ts"
import { formatModelLabel } from "./model-name.ts"
import { pickSession, sessionPicks } from "./session-pick.ts"

export function useSessionPick(model: AppModel, taskId: string, tabId: string) {
  const task = useRow(model, taskId)
  const tab = useStore(model.tabs)[taskId]?.find((row) => row.id === tabId)
  const known = useKnownEngines(model)
  const { kind, queue } = task?.tabStatus?.[tabId] ?? {}
  const stamp = [task?.engine?.id, task?.model, kind, queue].map((part) => part ?? "").join("|")
  const now = useSessionModel(model, taskId, tabId, stamp)
  const picked = useStore(sessionPicks)[liveKey(taskId, tabId)]
  const next: EnginePins = { ...now?.next, ...picked }
  const engine = now?.engine ?? task?.engine?.id ?? ""
  const row = known.find((e) => e.id === engine)
  const model_ = next.model ?? now?.model ?? task?.model ?? ""
  return {
    engine,
    row,
    engines: offeredEngines(known, engine),
    start: { engine, model: next.model ?? now?.pinned ?? "", effort: next.effort ?? now?.effort ?? "" },
    seen:
      next.model === undefined && now?.source === "history"
        ? formatModelLabel(engine, now.model ?? "", row?.models ?? [])
        : undefined,
    label: [
      row?.name ?? task?.engine?.name ?? engine,
      model_ ? formatModelLabel(engine, model_, row?.models ?? []) : "",
    ]
      .filter(Boolean)
      .join(" · "),
    pick: (pins: EnginePins) => {
      const stopped = tab !== undefined && (tab.alive === false || tab.engineAlive === false)
      void pickSession(model, { taskId, tabId, stopped }, pins)
    },
  }
}

export function SessionEngine(props: {
  model: AppModel
  taskId: string
  tabId: string
  onDone: () => void
  inDialog?: boolean
}) {
  const { model, taskId, tabId } = props
  const { engine, engines, start, seen, pick } = useSessionPick(model, taskId, tabId)
  const [other, setOther] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const at = other ?? engine
  const sets = useEngineSets(engines, at, start)
  const { set } = sets
  const target = engines.find((e) => e.id === at)
  const name = target?.name ?? at

  const atNextStart = async () => {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      /* act-ok: 3 engine dialog has busy */
      await model.client.request("task.setEngine", { taskId, engine: at, model: set.model, effort: set.effort })
      sets.keep()
      toast(t("enginePick.doneNext", { pick: setLabel(target, set, name) }))
      void loadSessionModel(model, taskId, tabId)
      props.onDone()
    } catch (err) {
      setError(requestErrorText(err))
    } finally {
      setBusy(false)
    }
  }
  const elsewhere = () => {
    if (busy) return
    sets.keep()
    props.onDone()
    openNewSessionFrom({ handoff: { taskId, tabId }, engine: at, pins: setPins(set) })
  }
  return (
    <EngineMenu
      inDialog={props.inDialog}
      engines={panelRows(engines)}
      sets={sets}
      running={{
        engine,
        pick: (pins) => {
          rememberSet({ ...start, ...pins })
          pick(pins)
        },
      }}
      onEngine={(id) => setOther(id === engine ? undefined : id)}
      onDone={props.onDone}
      defaultNote={seen}
      foot={
        at !== engine && (
          <>
            <p className={`${HINT} m-0`}>{t("enginePick.elsewhereNote", { engine: name })}</p>
            <ErrorLine>{error}</ErrorLine>
            <div className={`${ACTIONS} ${ACTIONS_STACK}`}>
              {tabId === "tab-1" && (
                <Button variant="link" busy={busy} onClick={() => void atNextStart()}>
                  {t("enginePick.nextStart", { engine: name })}
                </Button>
              )}
              <Button tone="primary" busy={busy} onClick={elsewhere}>
                {t(busy ? "enginePick.applying" : "enginePick.elsewhere", { engine: name })}
              </Button>
            </div>
          </>
        )
      }
    />
  )
}

function SessionEngineDialog({ model, taskId }: { model: AppModel; taskId: string }) {
  const tabId = useEngineTab(model, taskId) ?? "tab-1"
  return (
    <DialogShell title={t("enginePick.title")} keeps>
      <SessionEngine model={model} taskId={taskId} tabId={tabId} inDialog onDone={() => dialog.set(null)} />
    </DialogShell>
  )
}

export function openChangeEngine(model: AppModel, taskId: string): void {
  dialog.set(<SessionEngineDialog model={model} taskId={taskId} />)
}
