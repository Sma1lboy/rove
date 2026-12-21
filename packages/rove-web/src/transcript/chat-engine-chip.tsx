import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CHAT_ENGINE_COMPACT, CHAT_ENGINE_FULL, CHAT_ENGINE_TEXT } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { CLIP, DIM, RULE, rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import {
  MAGPIE_ENGINE,
  type MagpieOffer,
  pickBotModel,
  setObservedCompactWindow,
  setOptimisticBotModel,
  useBotEngines,
  useBotRuntime,
  useKnownEngines,
} from "../bots/bot-model.ts"
import { botTab, isBot } from "../bots/bots.ts"
import { BotSessionsMenu, confirmBotSwitch } from "../bots/engine/bot-engine-switch.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openChangeEngine } from "../new-session/engine-dialog.tsx"
import { ChipPopover, ChoiceMenu, SearchList } from "../new-session/new-session-menus.tsx"
import { type Choice, modelChipLabel, offeredEngines } from "../new-session/new-session.ts"
import type { EngineChoice } from "../sessions/task-dialogs.tsx"
import { tc } from "../shell/tui-copy.ts"
import { toast } from "../ui.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { MENU_NOTE, SUBMENU_DIM } from "../ui/chat/composer.ts"
import { liveKey } from "./headless-live.ts"
import { useEngineTab } from "./screen-chat.ts"

function EngineChipLabel({
  text,
  compact,
  icon,
}: { text: string; compact?: string; icon: EngineIconData | undefined }) {
  if (icon)
    return (
      <>
        <EngineIcon icon={icon} />
        <span className="sr-only">{text}</span>
      </>
    )
  const short = compact && compact !== text ? compact : null
  return (
    <>
      <span className={short ? CHAT_ENGINE_FULL : CHAT_ENGINE_TEXT}>{text}</span>
      {short && <span className={CHAT_ENGINE_COMPACT}>{short}</span>}
    </>
  )
}

export function ChatEngineChip({
  model,
  task,
  tabId,
  label,
}: { model: AppModel; task: TaskRow; tabId?: string; label: string }) {
  useLocale()
  const engines = useKnownEngines(model)
  const current = task.engine?.id ?? ""
  const engineTab = useEngineTab(model, task.id)
  if (isBot(task)) return <BotEngineChip model={model} task={task} tab={tabId ?? engineTab} label={label} />
  return (
    <ChipPopover
      field="chat-engine"
      align="end"
      chat
      sans
      title={`${t("chatbar.engine")} · ${label}`}
      label={<EngineChipLabel icon={engines.find((e) => e.id === current)?.icon} text={label} />}
    >
      {(close) => (
        <ChoiceMenu
          heading={t("chatbar.engine")}
          options={offeredEngines(engines, current).map((e) => ({ id: e.id, label: e.name, dim: e.ready === false }))}
          value={current}
          onPick={(id) => {
            close()
            const engine = engines.find((e) => e.id === id)
            if (!engine || id === current) return
            model.client.request("task.setEngine", { taskId: task.id, engine: id }).then(
              () => toast(tc("tasks", "toast.engineSwitched", { engine: engine.name })),
              (e) => toast(e instanceof Error ? e.message : String(e), "error"),
            )
          }}
          footer={
            <>
              <div className={RULE} />
              <Button
                variant="row"
                className={`${rowClass({ cursor: false })} hover:bg-hover`}
                onClick={() => {
                  close()
                  openChangeEngine(model, task.id)
                }}
              >
                {t("chatbar.modelEffort")}
              </Button>
            </>
          }
        />
      )}
    </ChipPopover>
  )
}

function BotEngineChip(props: {
  model: AppModel
  task: TaskRow
  tab: string | undefined
  label: string
}) {
  const { model, task } = props
  const { engines: offered, magpie, reload } = useBotEngines(model)
  const [view, setView] = useState<"engine" | "model" | string>("engine")
  const liveTab = props.tab ?? botTab([])
  const key = liveKey(task.id, liveTab)
  const runtime = useBotRuntime(model, task, liveTab, props.label)
  const { engines, live } = runtime
  const current = runtime.engineId
  const name = (id: string) => engines.find((e) => e.id === id)?.name ?? id
  const lastModelErr = useRef<string | null>(null)
  useEffect(() => {
    const err = live?.modelError ?? null
    if (err && err !== lastModelErr.current) {
      setOptimisticBotModel(key, null)
      toast(err, "error")
    }
    lastModelErr.current = err
  }, [live?.modelError, key])
  const picked = runtime.selectedModelId
  const modelOptions = runtime.modelOptions
  const showMagpie = Boolean(magpie && (magpie.reason !== "off" || current === MAGPIE_ENGINE))
  const choices = engines.filter((e) =>
    e.id === MAGPIE_ENGINE ? showMagpie : offered.includes(e.id) && (e.ready !== false || e.id === current),
  )
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), "error")
  const target = { taskId: task.id, tabId: liveTab }
  const from = runtime.engineName || name(current)
  const busy = !!live && !live.stopped && (live.working || !!live.checkin || !!live.ask || !!live.compacting)
  const stop = () => void model.client.request("tab.interrupt", target).catch(fail)
  return (
    <ChipPopover
      field="chat-engine"
      align="end"
      chat
      sans
      title={runtime.title || t("chatbar.engine")}
      onOpen={reload}
      onClose={() => setView("engine")}
      label={
        <EngineChipLabel
          icon={engines.find((e) => e.id === current)?.icon}
          text={runtime.summary || props.label}
          compact={runtime.compactSummary || undefined}
        />
      }
    >
      {(close) => {
        const done = () => {
          close()
          setView("engine")
        }
        if (view === MAGPIE_ENGINE || (view === "model" && current === MAGPIE_ENGINE)) {
          const switching = current !== MAGPIE_ENGINE
          return (
            <MagpieModels
              key="magpie"
              offer={magpie}
              heading={switching ? name(MAGPIE_ENGINE) : t("chatbar.model")}
              value={switching ? "" : picked}
              note={
                switching
                  ? busy
                    ? t("bots.engineBusy")
                    : t("bots.engineSwitchNote", { engine: name(MAGPIE_ENGINE), from })
                  : t("bots.magpieContinues")
              }
              onBack={() => setView("engine")}
              onPick={(id) => {
                done()
                if (!switching && id === picked) return
                if (!switching)
                  return void pickBotModel(model, { taskId: task.id, tabId: liveTab }, runtime, id).catch(fail)
                confirmBotSwitch(
                  model,
                  target,
                  {
                    engine: MAGPIE_ENGINE,
                    model: id,
                    name: `${name(MAGPIE_ENGINE)} · ${magpie?.models?.find((m) => m.id === id)?.label ?? id}`,
                    from,
                  },
                  () => setOptimisticBotModel(key, null),
                )
              }}
            />
          )
        }
        if (view === "model")
          return (
            <ChoiceMenu
              key="model"
              heading={t("chatbar.model")}
              options={modelOptions}
              value={picked}
              onBack={() => setView("engine")}
              footer={
                modelOptions.length === 0 ? (
                  <p className={MENU_NOTE}>{t("bots.modelNone", { engine: runtime.engineName || props.label })}</p>
                ) : undefined
              }
              onPick={(id) => {
                done()
                if (id === picked) return
                pickBotModel(model, { taskId: task.id, tabId: liveTab }, runtime, id).catch(fail)
              }}
            />
          )
        if (view === "sessions")
          return (
            <BotSessionsMenu model={model} target={target} name={name} onBack={() => setView("engine")} onDone={done} />
          )
        if (view !== "engine")
          return (
            <ChoiceMenu
              key={`switch:${view}`}
              heading={t("bots.engine")}
              options={[{ id: view, label: t("bots.engineSwitch", { engine: name(view) }), disabled: busy }]}
              value=""
              onBack={() => setView("engine")}
              footer={
                <>
                  <p className={MENU_NOTE}>
                    {busy ? t("bots.engineBusy") : t("bots.engineSwitchNote", { engine: name(view), from })}
                  </p>
                  {busy && <StopRow onStop={stop} />}
                </>
              }
              onPick={(id) => {
                done()
                confirmBotSwitch(model, target, { engine: id, name: name(id), from }, () =>
                  setOptimisticBotModel(key, null),
                )
              }}
            />
          )
        return (
          <ChoiceMenu
            key="engine"
            heading={t("bots.engine")}
            options={choices.map((e) => ({
              id: e.id,
              label: e.name,
              ...(e.id === MAGPIE_ENGINE && !magpie?.ready ? { note: t("bots.magpieUnavailable") } : {}),
            }))}
            value={current}
            onPick={(id) => (id === current ? done() : setView(id))}
            footer={
              <>
                <ModelMenuRow
                  label={runtime.modelLabel || t("bots.modelEngineDefault")}
                  onOpen={() => setView("model")}
                />
                <MenuRow title={t("bots.sessions")} label="" onOpen={() => setView("sessions")} />
                {busy && <StopRow onStop={stop} />}
                {current === "claude" && (
                  // biome-ignore lint/a11y/noLabelWithoutControl: the control is the Switch button inside
                  <label className={`${rowClass({ cursor: false })} cursor-pointer hover:bg-hover`}>
                    <span>{t("chatbar.maxMode")}</span>
                    <span className={DIM}>
                      <Switch
                        on={!!runtime.compactWindow}
                        aria-label={t("chatbar.maxMode")}
                        onClick={() => {
                          const window = runtime.compactWindow ? null : MAX_MODE_WINDOW
                          model.client
                            .request("bots.setCompactWindow" as never, { taskId: task.id, tabId: liveTab, window })
                            .then(() => setObservedCompactWindow(key, window), fail)
                        }}
                      />
                    </span>
                  </label>
                )}
              </>
            }
          />
        )
      }}
    </ChipPopover>
  )
}

const MAX_MODE_WINDOW = 1_000_000

const magpieWhy = (offer: MagpieOffer | undefined): string =>
  offer?.ready
    ? t("bots.magpieEmpty")
    : offer?.reason === "off"
      ? t("bots.magpieOff")
      : offer?.reason === "refused"
        ? t("bots.magpieRefused")
        : t("bots.magpieDown")

function MagpieModels(props: {
  offer: MagpieOffer | undefined
  heading: string
  value: string
  note: string
  onBack: () => void
  onPick: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const models = props.offer?.ready ? (props.offer.models ?? []) : []
  if (models.length === 0)
    return (
      <ChoiceMenu
        heading={props.heading}
        options={[]}
        value=""
        onBack={props.onBack}
        onPick={() => {}}
        footer={<p className={MENU_NOTE}>{magpieWhy(props.offer)}</p>}
      />
    )
  const words = query.trim().toLowerCase()
  const rows = models
    .filter((m) => !words || m.id.toLowerCase().includes(words) || m.label?.toLowerCase().includes(words))
    .map((m) => ({
      key: m.id,
      text: m.label || m.id,
      ...(m.label && m.label !== m.id ? { detail: m.id } : {}),
      checked: m.id === props.value,
    }))
  return (
    <SearchList
      back={{ label: props.heading, onClick: props.onBack }}
      placeholder={t("bots.magpieSearch")}
      empty={t("bots.magpieNoMatch")}
      rows={rows}
      query={query}
      onQuery={setQuery}
      footer={<p className={MENU_NOTE}>{props.note}</p>}
      onPick={(id) => props.onPick(id)}
    />
  )
}

function StopRow({ onStop }: { onStop: () => void }) {
  return (
    <Button variant="row" className={`${rowClass({ cursor: false })} hover:bg-hover`} onClick={onStop}>
      <span>{t("bots.engineStop")}</span>
    </Button>
  )
}

function MenuRow({ title, label, onOpen }: { title: string; label: string; onOpen: () => void }) {
  return (
    <Button variant="row" className={`${rowClass({ cursor: false })} hover:bg-hover`} onClick={onOpen}>
      <span>{title}</span>
      <span className={`${SUBMENU_DIM} min-w-0 text-muted-foreground`}>
        <span className={CLIP}>{label}</span>
        <Chevron right />
      </span>
    </Button>
  )
}

function ModelMenuRow({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <>
      <div className={RULE} />
      <MenuRow title={t("chatbar.model")} label={label} onOpen={onOpen} />
    </>
  )
}

export function HandoffEngineChip({
  choice,
  models,
  model,
  onModel,
}: {
  choice: EngineChoice
  models: readonly Choice[]
  model: string
  onModel: (id: string) => void
}) {
  const [showModels, setShowModels] = useState(false)
  const current = choice.engines.find((e) => e.id === choice.engine && e.ready !== false)
  const label = modelChipLabel(models, model, t("newChat.defaultModel"))
  const text = current ? (model ? `${current.name} · ${label}` : current.name) : t("newChat.choose")
  return (
    <ChipPopover
      field="engine"
      align="end"
      chat
      sans
      title={`${t("chatbar.engine")} · ${text}`}
      onClose={() => setShowModels(false)}
      label={<EngineChipLabel icon={undefined} text={text} />}
    >
      {(close) =>
        showModels ? (
          <ChoiceMenu
            key="model"
            heading={t("chatbar.model")}
            options={models}
            value={model}
            onBack={() => setShowModels(false)}
            onPick={(id) => {
              onModel(id)
              close()
            }}
          />
        ) : (
          <ChoiceMenu
            key="engine"
            heading={t("chatbar.engine")}
            options={choice.engines.map((e) => ({ id: e.id, label: e.name, dim: e.ready === false }))}
            value={choice.engine}
            onPick={(id) => {
              choice.setEngine(id)
              close()
            }}
            footer={models.length > 1 ? <ModelMenuRow label={label} onOpen={() => setShowModels(true)} /> : undefined}
          />
        )
      }
    </ChipPopover>
  )
}
