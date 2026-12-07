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
import { RULE, rowClass } from "./ui/composer.ts"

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
  const live = useStore(headlessLive)[liveKey(task.id, tab ?? "")]
  if (isBot(task)) {
    const picked = live?.model ?? ""
    const ids = [...new Set([picked, ...(engines.find((e) => e.id === "claude")?.models ?? []).map((m) => m.id)])]
    return (
      <ChipPopover
        field="chat-engine"
        title={t("chatbar.model")}
        label={
          <>
            <IconCpu className="block size-4 flex-none" stroke={1.75} aria-hidden="true" />
            <span className="min-w-0 truncate font-sans text-meta leading-4">{picked || label}</span>
          </>
        }
      >
        {(close) => (
          <ChoiceMenu
            heading={t("chatbar.model")}
            options={ids.filter(Boolean).map((id) => ({ id, label: id }))}
            value={picked}
            onPick={(id) => {
              close()
              if (!tab || id === picked) return
              model.client
                .request("live.control", { taskId: task.id, tabId: tab, op: "model", model: id })
                .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
            }}
          />
        )}
      </ChipPopover>
    )
  }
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
