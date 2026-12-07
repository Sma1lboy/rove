import { IconCpu } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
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
import { MENU_NOTE, RULE, rowClass } from "./ui/composer.ts"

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
  const { model, task, tab, engines } = props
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
  const live = useStore(headlessLive)[liveKey(task.id, props.tab ?? "")]
  const current = task.engine?.id ?? ""
  const name = (id: string) => engines.find((e) => e.id === id)?.name ?? id
  const picked = live?.model ?? ""
  const models = [...new Set([picked, ...(engines.find((e) => e.id === current)?.models ?? []).map((m) => m.id)])]
  const choices = engines.filter((e) => offered.includes(e.id) && (e.ready !== false || e.id === current))
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), "error")
  return (
    <ChipPopover
      field="chat-engine"
      title={t("chatbar.engine")}
      label={
        <>
          <IconCpu className="block size-4 flex-none" stroke={1.75} aria-hidden="true" />
          <span className="min-w-0 truncate font-sans text-meta leading-4">
            {picked ? `${name(current)} · ${picked}` : name(current) || props.label}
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
              heading={t("chatbar.model")}
              options={models.filter(Boolean).map((id) => ({ id, label: id }))}
              value={picked}
              onBack={() => setView("engine")}
              onPick={(id) => {
                done()
                if (!tab || id === picked) return
                model.client
                  .request("live.control", { taskId: task.id, tabId: tab, op: "model", model: id })
                  .catch(fail)
              }}
            />
          )
        if (view !== "engine")
          return (
            <ChoiceMenu
              heading={t("bots.engine")}
              options={[{ id: view, label: t("bots.engineSwitch", { engine: name(view) }) }]}
              value=""
              onBack={() => setView("engine")}
              footer={
                <p className={MENU_NOTE}>{t("bots.engineSwitchNote", { engine: name(view), from: name(current) })}</p>
              }
              onPick={(id) => {
                done()
                if (!tab) return
                model.client
                  .request("bots.setEngine", { taskId: task.id, tabId: tab, engine: id })
                  .then(() => toast(t("bots.engineSwitched", { engine: name(id) })), fail)
              }}
            />
          )
        return (
          <ChoiceMenu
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
                  {t("chatbar.model")}
                </Button>
              </>
            }
          />
        )
      }}
    </ChipPopover>
  )
}
