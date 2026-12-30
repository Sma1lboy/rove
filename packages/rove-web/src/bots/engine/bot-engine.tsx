import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useId, useState } from "react"
import { EngineMenu, MenuRow } from "../../engine-pick/engine-menu.tsx"
import {
  type EnginePins,
  type PanelEngine,
  rememberSet,
  setLabel,
  setPins,
  useEngineSets,
} from "../../engine-pick/engine-set.ts"
import { t } from "../../i18n/index.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { openingWords } from "../../new-session/opening-session.ts"
import { lastSent, stopTurn, useStopping } from "../../terminal/composer/stop-turn.ts"
import { draftKey } from "../../terminal/composer/term-drafts.ts"
import { liveKey } from "../../transcript/headless-live.ts"
import { toast } from "../../ui.ts"
import { HINT } from "../../ui/controls/text.ts"
import {
  MAGPIE_ENGINE,
  type MagpieOffer,
  loadSessionModel,
  pickBotModel,
  setObservedCompactWindow,
  setOptimisticBotModel,
  type useBotEngines,
  type useBotRuntime,
} from "../bot-model.ts"

const MAX_MODE_WINDOW = 1_000_000

function magpieWhy(offer: MagpieOffer | undefined): string | undefined {
  if (offer?.ready) return offer.models?.length ? undefined : t("bots.magpieEmpty")
  if (offer?.reason === "off") return t("bots.magpieOff")
  return t(offer?.reason === "refused" ? "bots.magpieRefused" : "bots.magpieDown")
}

export function botRows(
  offer: ReturnType<typeof useBotEngines>,
  runtime: ReturnType<typeof useBotRuntime>,
): PanelEngine[] {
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
  onEffort: (effort: string) => void
  onSessions: () => void
  onDone: () => void
}) {
  const { model, target, runtime, effort } = props
  const { live, engineId: current, selectedModelId } = runtime
  const maxId = useId()
  const [picked, setPicked] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const stopping = useStopping(target.taskId, target.tabId)
  const engines = botRows(props.offer, runtime)
  const at = picked ?? current
  const sets = useEngineSets(engines, at, { engine: current, model: selectedModelId, effort })
  const { set } = sets
  const row = engines.find((e) => e.id === at)
  const name = row?.name ?? at
  const other = at !== current
  const working = !!live && !live.stopped && (live.working || !!live.checkin || !!live.ask || !!live.compacting)
  const key = liveKey(target.taskId, target.tabId)
  const blocked = busy || !!row?.why || (row?.needsModel && !set.model) || working

  const apply = async () => {
    if (blocked) return
    setBusy(true)
    setError("")
    try {
      /* act-ok: 3 engine dialog has busy */
      await model.client.request("bots.setEngine", { ...target, engine: at, ...setPins(set) })
      setOptimisticBotModel(key, null)
      toast(t("enginePick.doneNow", { pick: setLabel(row, set, name) }))
      sets.keep()
      props.onDone()
    } catch (err) {
      setError(requestErrorText(err))
    } finally {
      setBusy(false)
      void loadSessionModel(model, target.taskId, target.tabId)
    }
  }
  const pick = ({ model: id, effort: level }: EnginePins) => {
    rememberSet({
      ...set,
      ...(id === undefined ? {} : { model: id }),
      ...(level === undefined ? {} : { effort: level }),
    })
    if (level !== undefined) props.onEffort(level)
    if (id === undefined) return
    void pickBotModel(model, target, runtime, id)
      .catch((err) => toast(requestErrorText(err), "error"))
      .finally(() => loadSessionModel(model, target.taskId, target.tabId))
  }
  const act = (op: string, args: Record<string, unknown> = {}) =>
    model.client.request(op as never, { ...target, ...args }).then(
      () => true,
      (err) => {
        toast(requestErrorText(err), "error")
        return false
      },
    )

  return (
    <EngineMenu
      engines={engines}
      sets={sets}
      running={{ engine: current, pick }}
      onEngine={setPicked}
      onDone={props.onDone}
      more={
        <>
          {at === "claude" && !other && (
            <div className={`${rowClass({ cursor: false })} justify-between`}>
              <span id={maxId}>{t("chatbar.maxMode")}</span>
              <Switch
                key={key}
                on={!!runtime.compactWindow}
                aria-labelledby={maxId}
                onFlip={(on) => {
                  const window = on ? MAX_MODE_WINDOW : null
                  return act("bots.setCompactWindow", { window }).then(
                    (ok) => ok && setObservedCompactWindow(key, window),
                  )
                }}
              />
            </div>
          )}
          <MenuRow field="bot-sessions" title={t("bots.sessions")} onOpen={props.onSessions} />
        </>
      }
      foot={
        other && (
          <>
            <p className={`${HINT} m-0`}>
              {t(working ? "bots.engineBusy" : "bots.engineSwitchNote", { engine: name, from: runtime.engineName })}
            </p>
            <ErrorLine>{error}</ErrorLine>
            <div className={ACTIONS}>
              {working && (
                <Button
                  variant="link"
                  busy={stopping}
                  onClick={() =>
                    void stopTurn(
                      model,
                      target.taskId,
                      target.tabId,
                      lastSent.get(draftKey(target.taskId, target.tabId)) ?? openingWords.get()[target.taskId] ?? "",
                    )
                  }
                >
                  {t("bots.engineStop")}
                </Button>
              )}
              <Button tone="primary" disabled={!!blocked} onClick={() => void apply()}>
                {t(busy ? "enginePick.applying" : "bots.engineSwitch", { engine: name })}
              </Button>
            </div>
          </>
        )
      }
    />
  )
}
