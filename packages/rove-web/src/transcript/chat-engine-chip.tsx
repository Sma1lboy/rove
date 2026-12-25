import { CHAT_ENGINE_COMPACT, CHAT_ENGINE_FULL, CHAT_ENGINE_TEXT } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import {
  loadSessionModel,
  sessionModels,
  setOptimisticBotModel,
  useBotEngines,
  useBotRuntime,
} from "../bots/bot-model.ts"
import { botTab, isBot } from "../bots/bots.ts"
import { BotSessionsMenu } from "../bots/engine/bot-engine-switch.tsx"
import { BotEngine } from "../bots/engine/bot-engine.tsx"
import { PanelFrame } from "../engine-pick/engine-panel.tsx"
import { SessionEngine, useSessionPick } from "../engine-pick/session-engine.tsx"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ChipPopover } from "../new-session/new-session-menus.tsx"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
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

function ChatChip(props: {
  title: string
  label: ReactNode
  onOpen: () => void
  onClose?: () => void
  children: (close: () => void) => ReactNode
}) {
  return <ChipPopover field="chat-engine" align="end" chat sans tall {...props} />
}

export function ChatEngineChip({
  model,
  task,
  tabId,
  label,
}: { model: AppModel; task: TaskRow; tabId?: string; label: string }) {
  useLocale()
  const engineTab = useEngineTab(model, task.id)
  const tab = tabId ?? engineTab
  return isBot(task) ? (
    <BotEngineChip model={model} task={task} tabId={tab ?? botTab([])} label={label} />
  ) : (
    <SessionEngineChip model={model} task={task} tabId={tab ?? "tab-1"} label={label} />
  )
}

type ChipProps = { model: AppModel; task: TaskRow; tabId: string; label: string }

function SessionEngineChip({ model, task, tabId, label }: ChipProps) {
  const now = useSessionPick(model, task.id, tabId)
  const text = now.label || label
  return (
    <ChatChip
      title={`${t("enginePick.title")}: ${text}`}
      label={<EngineChipLabel icon={now.row?.icon} text={text} />}
      onOpen={() => void loadSessionModel(model, task.id, tabId)}
    >
      {(close) => (
        <SessionEngine model={model} taskId={task.id} tabId={tabId} onDone={close}>
          {(body, foot) => <PanelFrame foot={foot}>{body}</PanelFrame>}
        </SessionEngine>
      )}
    </ChatChip>
  )
}

function BotEngineChip({ model, task, tabId, label }: ChipProps) {
  const offer = useBotEngines(model)
  const [sessions, setSessions] = useState(false)
  const runtime = useBotRuntime(model, task, tabId, label)
  const { engines, live } = runtime
  const target = { taskId: task.id, tabId }
  const key = liveKey(task.id, tabId)
  const effort = useStore(sessionModels)[key]?.effort ?? ""
  const lastModelErr = useRef<string | null>(null)
  useEffect(() => {
    const err = live?.modelError ?? null
    if (err && err !== lastModelErr.current) {
      setOptimisticBotModel(key, null)
      toast(err, "error")
    }
    lastModelErr.current = err
  }, [live?.modelError, key])
  return (
    <ChatChip
      title={runtime.title || t("enginePick.title")}
      onOpen={() => {
        offer.reload()
        void loadSessionModel(model, task.id, tabId)
      }}
      onClose={() => setSessions(false)}
      label={
        <EngineChipLabel
          icon={engines.find((e) => e.id === runtime.engineId)?.icon}
          text={runtime.summary || label}
          compact={runtime.compactSummary || undefined}
        />
      }
    >
      {(close) =>
        sessions ? (
          <BotSessionsMenu
            model={model}
            target={target}
            name={(id) => engines.find((e) => e.id === id)?.name ?? id}
            onBack={() => setSessions(false)}
            onDone={close}
          />
        ) : (
          <BotEngine
            model={model}
            target={target}
            runtime={runtime}
            offer={offer}
            effort={effort}
            onSessions={() => setSessions(true)}
            onDone={close}
          />
        )
      }
    </ChatChip>
  )
}
