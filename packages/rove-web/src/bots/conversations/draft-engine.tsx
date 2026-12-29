import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { EffortWord } from "../../engine-pick/effort.tsx"
import { EngineMenu } from "../../engine-pick/engine-menu.tsx"
import { setLabel, setPins, useEngineSets } from "../../engine-pick/engine-set.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useStore } from "../../store.ts"
import { liveKey } from "../../transcript/headless-live.ts"
import { loadSessionModel, sessionModels, useBotEngines, useBotRuntime } from "../bot-model.ts"
import { botTab } from "../bots.ts"
import { botRows } from "../engine/bot-engine.tsx"
import { ChatChip, EngineChipLabel } from "./chat-chip.tsx"
import { conversationDrafts, editDraft } from "./conversations.ts"

export function DraftEngineChip({ model, task }: { model: AppModel; task: TaskRow }) {
  const tabs = useStore(model.tabs)[task.id] ?? []
  const tabId = botTab(tabs)
  const offer = useBotEngines(model)
  const runtime = useBotRuntime(model, task, tabId, task.engine?.name ?? "")
  const effort = useStore(sessionModels)[liveKey(task.id, tabId)]?.effort ?? ""
  const engines = botRows(offer, runtime)
  const pins = useStore(conversationDrafts)[task.id]?.pins
  const now = pins
    ? { engine: pins.engine, model: pins.model ?? "", effort: pins.effort ?? "" }
    : { engine: runtime.engineId, model: runtime.selectedModelId, effort }
  const row = engines.find((e) => e.id === now.engine)
  const text = pins
    ? setLabel(row, { engine: now.engine, model: now.model, effort: "" }, row?.name ?? now.engine)
    : runtime.summary
  return (
    <ChatChip
      title={`${t("enginePick.title")}: ${[text, now.effort].filter(Boolean).join(" · ")}`}
      onOpen={() => {
        offer.reload()
        void loadSessionModel(model, task.id, tabId)
      }}
      label={
        <EngineChipLabel
          icon={row?.icon}
          text={text}
          level={now.effort}
          effort={
            !!row?.effortLevels?.length && (
              <EffortWord
                key={row.id}
                wordClass="pl-1"
                levels={row.effortLevels}
                value={now.effort}
                onStep={(next) =>
                  editDraft(task.id, {
                    pins: { engine: now.engine, ...setPins({ model: now.model, effort: next }) },
                  })
                }
              />
            )
          }
        />
      }
    >
      {(close) => <DraftEngine botTaskId={task.id} engines={engines} now={now} onDone={close} />}
    </ChatChip>
  )
}

function DraftEngine(props: {
  botTaskId: string
  engines: ReturnType<typeof botRows>
  now: { readonly engine: string; readonly model: string; readonly effort: string }
  onDone: () => void
}) {
  const { engines, now } = props
  const [picked, setPicked] = useState<string>()
  const at = picked ?? now.engine
  const sets = useEngineSets(engines, at, now)
  const row = engines.find((e) => e.id === at)
  const changed = at !== now.engine || sets.set.model !== now.model || sets.set.effort !== now.effort
  return (
    <EngineMenu
      engines={engines}
      sets={sets}
      onEngine={setPicked}
      onDone={props.onDone}
      foot={
        changed && (
          <div className={ACTIONS}>
            <Button
              tone="primary"
              disabled={!!row?.why || (!!row?.needsModel && !sets.set.model)}
              onClick={() => {
                editDraft(props.botTaskId, { pins: { engine: at, ...setPins(sets.set) } })
                sets.keep()
                props.onDone()
              }}
            >
              {t("bots.conversationEngine")}
            </Button>
          </div>
        )
      }
    />
  )
}
