import { IconCpu } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, isBot } from "./bots.ts"
import { type PickerEngine, openChangeEngine } from "./engine-dialog.tsx"
import { headlessLive, liveKey } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { ChipPopover, ChoiceMenu } from "./new-session-menus.tsx"
import { offeredEngines } from "./new-session.ts"
import { useEngineTab } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { tc } from "./tui-copy.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { CLIP, MENU_NOTE, RULE, SUBMENU_DIM, rowClass } from "./ui/composer.ts"

let known: readonly PickerEngine[] = []

export function ChatEngineChip({ model, task, label }: { model: AppModel; task: TaskRow; label: string }) {
  const [engines, setEngines] = useState(known)
  useEffect(() => {
    let live = true
    model.client.request<{ engines: PickerEngine[] }>("engines.list", { all: true }).then(
      (reply) => {
        known = reply.engines
        if (live) setEngines(known)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [model])
  const current = task.engine?.id ?? ""
  const tab = useEngineTab(model, task.id)
  if (isBot(task)) return <BotEngineChip model={model} task={task} tab={tab} engines={engines} label={label} />
  return (
    <ChipPopover
      field="chat-engine"
      align="end"
      sans
      title={t("chatbar.engine")}
      label={
        <>
          <IconCpu className="block size-4 flex-none" stroke={1.75} aria-hidden="true" />
          <span className="min-w-0 truncate font-sans text-meta leading-4">{label}</span>
        </>
      }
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

let headless: readonly string[] = []

function BotEngineChip(props: {
  model: AppModel
  task: TaskRow
  tab: string | undefined
  engines: readonly PickerEngine[]
  label: string
}) {
  const { model, task, engines } = props
  const [offered, setOffered] = useState(headless)
  const [view, setView] = useState<"engine" | "model" | string>("engine")
  useEffect(() => {
    let on = true
    model.client.request<{ engines: string[] }>("bots.engines").then(
      (reply) => {
        headless = reply.engines
        if (on) setOffered(headless)
      },
      () => {},
    )
    return () => {
      on = false
    }
  }, [model])
  const liveTab = props.tab ?? botTab([])
  const live = useStore(headlessLive)[liveKey(task.id, liveTab)]
  const current = live?.engine || task.engine?.id || ""
  const name = (id: string) => engines.find((e) => e.id === id)?.name ?? id
  const [optimistic, setOptimistic] = useState<{ engine: string; from: string; model: string } | null>(null)
  const serverModel = live?.model || task.model || ""
  const lastModelErr = useRef<string | null>(null)
  useEffect(() => {
    const err = live?.modelError ?? null
    if (err && err !== lastModelErr.current) {
      setOptimistic(null)
      toast(err, "error")
    }
    lastModelErr.current = err
  }, [live?.modelError])
  const lastTurnErr = useRef<string | null>(null)
  useEffect(() => {
    const err = live?.error ?? null
    if (err && err !== lastTurnErr.current) toast(err, "error")
    lastTurnErr.current = err
  }, [live?.error])
  const picked =
    optimistic && optimistic.engine === current && optimistic.from === serverModel ? optimistic.model : serverModel
  const sourceModels =
    live?.models && live.models.length > 0 ? live.models : (engines.find((e) => e.id === current)?.models ?? [])
  const seenIds = new Set<string>()
  const modelOptions: { readonly id: string; readonly label: string }[] = []
  for (const m of sourceModels) {
    if (!m.id || seenIds.has(m.id)) continue
    seenIds.add(m.id)
    modelOptions.push({ id: m.id, label: m.label ?? m.id })
  }
  if (picked && !seenIds.has(picked)) modelOptions.unshift({ id: picked, label: picked })
  const modelLabel = (id: string): string => modelOptions.find((m) => m.id === id)?.label ?? id
  const choices = engines.filter((e) => offered.includes(e.id) && (e.ready !== false || e.id === current))
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), "error")
  return (
    <ChipPopover
      field="chat-engine"
      align="end"
      sans
      title={t("chatbar.engine")}
      onClose={() => setView("engine")}
      label={
        <>
          <IconCpu className="block size-4 flex-none" stroke={1.75} aria-hidden="true" />
          <span className="min-w-0 truncate font-sans text-meta leading-4">
            {picked ? `${name(current)} · ${modelLabel(picked)}` : name(current) || props.label}
          </span>
        </>
      }
    >
      {(close) => {
        const done = () => {
          close()
          setView("engine")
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
                  <p className={MENU_NOTE}>{t("bots.modelNone", { engine: name(current) || props.label })}</p>
                ) : undefined
              }
              onPick={(id) => {
                done()
                if (id === picked) return
                setOptimistic({ engine: current, from: serverModel, model: id })
                model.client
                  .request("bots.setModel" as never, { taskId: task.id, tabId: liveTab, model: id })
                  .catch((err) => {
                    setOptimistic(null)
                    fail(err)
                  })
              }}
            />
          )
        if (view !== "engine")
          return (
            <ChoiceMenu
              key={`switch:${view}`}
              heading={t("bots.engine")}
              options={[{ id: view, label: t("bots.engineSwitch", { engine: name(view) }) }]}
              value=""
              onBack={() => setView("engine")}
              footer={
                <p className={MENU_NOTE}>{t("bots.engineSwitchNote", { engine: name(view), from: name(current) })}</p>
              }
              onPick={(id) => {
                done()
                model.client
                  .request("bots.setEngine", { taskId: task.id, tabId: liveTab, engine: id })
                  .then(() => toast(t("bots.engineSwitched", { engine: name(id) })), fail)
              }}
            />
          )
        return (
          <ChoiceMenu
            key="engine"
            heading={t("bots.engine")}
            options={choices.map((e) => ({ id: e.id, label: e.name }))}
            value={current}
            onPick={(id) => (id === current ? done() : setView(id))}
            footer={
              <>
                <div className={RULE} />
                <Button
                  variant="row"
                  className={`${rowClass({ cursor: false })} hover:bg-hover`}
                  onClick={() => setView("model")}
                >
                  <span>{t("chatbar.model")}</span>
                  <span className={`${SUBMENU_DIM} min-w-0 text-muted`}>
                    <span className={CLIP}>{picked ? modelLabel(picked) : t("bots.modelDefault")}</span>
                    <Chevron right />
                  </span>
                </Button>
              </>
            }
          />
        )
      }}
    </ChipPopover>
  )
}
