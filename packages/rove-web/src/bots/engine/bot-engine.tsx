import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useId, useState } from "react"
import { EnginePanel, PanelFrame } from "../../engine-pick/engine-panel.tsx"
import { type PanelEngine, setLabel, setPins, useEngineSets } from "../../engine-pick/engine-set.ts"
import { t } from "../../i18n/index.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { liveKey } from "../../transcript/headless-live.ts"
import { toast } from "../../ui.ts"
import { HINT } from "../../ui/controls/text.ts"
import {
  MAGPIE_ENGINE,
  type MagpieOffer,
  type useBotEngines,
  type useBotRuntime,
  loadSessionModel,
  pickBotModel,
  setObservedCompactWindow,
  setOptimisticBotModel,
} from "../bot-model.ts"

const MAX_MODE_WINDOW = 1_000_000

function magpieWhy(offer: MagpieOffer | undefined): string | undefined {
  if (offer?.ready) return offer.models?.length ? undefined : t("bots.magpieEmpty")
  if (offer?.reason === "off") return t("bots.magpieOff")
  return t(offer?.reason === "refused" ? "bots.magpieRefused" : "bots.magpieDown")
}

function botRows(offer: ReturnType<typeof useBotEngines>, runtime: ReturnType<typeof useBotRuntime>): PanelEngine[] {
  const { engines, magpie, effortLevels } = offer
  const current = runtime.engineId
  return runtime.engines.flatMap((e): PanelEngine[] => {
    const isMagpie = e.id === MAGPIE_ENGINE
    const listed = isMagpie
      ? magpie && (magpie.reason !== "off" || e.id === current)
      : engines.includes(e.id) && (e.ready !== false || e.id === current)
    if (!listed) return []
    const why = isMagpie ? magpieWhy(magpie) : undefined
    return [
      {
        ...e,
        effortLevels: effortLevels?.[e.id] ?? e.effortLevels,
        ...(e.id === current ? { models: runtime.modelOptions } : {}),
        needsModel: isMagpie || (e.id === current && runtime.selectedModelId !== ""),
        ...(why ? { why, note: t("bots.magpieUnavailable") } : {}),
      },
    ]
  })
}

export function BotEngine(props: {
  model: AppModel
  target: { readonly taskId: string; readonly tabId: string }
  runtime: ReturnType<typeof useBotRuntime>
  offer: ReturnType<typeof useBotEngines>
  effort: string
  onSessions: () => void
  onDone: () => void
}) {
  const { model, target, runtime, effort } = props
  const { live, engineId: current, selectedModelId } = runtime
  const maxId = useId()
  const [picked, setPicked] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const engines = botRows(props.offer, runtime)
  const at = picked ?? current
  const sets = useEngineSets(engines, at, { engine: current, model: selectedModelId, effort })
  const { set } = sets
  const row = engines.find((e) => e.id === at)
  const name = row?.name ?? at
  const other = at !== current
  const working = !!live && !live.stopped && (live.working || !!live.checkin || !!live.ask || !!live.compacting)
  const key = liveKey(target.taskId, target.tabId)
  const newModel = set.model !== selectedModelId
  const newEffort = set.effort !== effort
  const blocked =
    busy || !!row?.why || (row?.needsModel && !set.model) || (other ? working : !newModel && !newEffort)

  const send = async (): Promise<string> => {
    const pick = setLabel(row, set, name)
    if (other) {
      await model.client.request("bots.setEngine", { ...target, engine: at, ...setPins(set) })
      setOptimisticBotModel(key, null)
      return t("enginePick.doneNow", { pick })
    }
    if (newModel) await pickBotModel(model, target, runtime, set.model)
    if (!newEffort) return t("enginePick.doneNow", { pick })
    const { applied } = await model.client.request<{ applied: "now" | "next-start" }>("bots.setEffort" as never, {
      ...target,
      ...(set.effort ? { effort: set.effort } : {}),
    })
    return t(applied === "now" ? "enginePick.doneNow" : "enginePick.doneNext", { pick })
  }
  const apply = async () => {
    if (blocked) return
    setBusy(true)
    setError("")
    try {
      toast(await send())
      sets.keep()
      props.onDone()
    } catch (err) {
      setError(requestErrorText(err))
    } finally {
      setBusy(false)
      void loadSessionModel(model, target.taskId, target.tabId)
    }
  }
  const act = (op: string, args: Record<string, unknown> = {}) =>
    model.client.request(op as never, { ...target, ...args }).then(
      () => true,
      (err) => {
        toast(requestErrorText(err), "error")
        return false
      },
    )

  const note = other
    ? t(working ? "bots.engineBusy" : "bots.engineSwitchNote", { engine: name, from: runtime.engineName })
    : at === MAGPIE_ENGINE && newModel
      ? t("bots.magpieContinues")
      : ""
  return (
    <PanelFrame
      foot={
        <>
          {note && <p className={`${HINT} m-0`}>{note}</p>}
          <ErrorLine>{error}</ErrorLine>
          <div className={ACTIONS}>
            {working && (
              <Button variant="link" onClick={() => void act("tab.interrupt")}>
                {t("bots.engineStop")}
              </Button>
            )}
            <Button tone="primary" disabled={!!blocked} onClick={() => void apply()}>
              {t(busy ? "enginePick.applying" : other ? "bots.engineSwitch" : "enginePick.applyBot", { engine: name })}
            </Button>
          </div>
        </>
      }
    >
      <EnginePanel engines={engines} sets={sets} onEngine={setPicked} autoFocus onEnter={() => void apply()} />
      <div className="-mx-2 flex flex-col border-t-hairline border-t-border pt-2">
        {current === "claude" && (
          <div className="flex items-center justify-between px-2 py-1 w-narrow:min-h-11">
            <span id={maxId}>{t("chatbar.maxMode")}</span>
            <Switch
              on={!!runtime.compactWindow}
              aria-labelledby={maxId}
              onClick={() => {
                const window = runtime.compactWindow ? null : MAX_MODE_WINDOW
                void act("bots.setCompactWindow", { window }).then((ok) => ok && setObservedCompactWindow(key, window))
              }}
            />
          </div>
        )}
        <Button
          variant="row"
          className={`${rowClass({ cursor: false })} justify-between hover:bg-hover`}
          onClick={props.onSessions}
        >
          <span>{t("bots.sessions")}</span>
          <Chevron right className="text-muted-foreground" />
        </Button>
      </div>
    </PanelFrame>
  )
}
