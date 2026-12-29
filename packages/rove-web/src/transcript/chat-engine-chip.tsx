import { useEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import {
  loadSessionModel,
  sessionModels,
  setOptimisticBotModel,
  useBotEngines,
  useBotRuntime,
} from "../bots/bot-model.ts"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { ChatChip, EngineChipLabel } from "../bots/conversations/chat-chip.tsx"
import { BotSessionsMenu } from "../bots/engine/bot-engine-switch.tsx"
import { BotEngine, botRows } from "../bots/engine/bot-engine.tsx"
import { EffortWord, useEffortPick } from "../engine-pick/effort.tsx"
import { SessionEngine, useSessionPick, whyFailed } from "../engine-pick/session-engine.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { liveKey } from "./headless-live.ts"
import { useEngineTab } from "./screen-chat.ts"

export function ChatEngineChip({
  model,
  task,
  tabId,
  label,
}: { model: AppModel; task: TaskRow; tabId?: string; label: string }) {
  useLocale()
  const engineTab = useEngineTab(model, task.id)
  const tab = tabId ?? engineTab
  return chatsAsBot(task) ? (
    <BotEngineChip model={model} task={task} tabId={tab ?? botTab([])} label={label} />
  ) : (
    <SessionEngineChip model={model} task={task} tabId={tab ?? "tab-1"} label={label} />
  )
}

type ChipProps = { model: AppModel; task: TaskRow; tabId: string; label: string }

function SessionEngineChip({ model, task, tabId, label }: ChipProps) {
  const now = useSessionPick(model, task.id, tabId)
  const { effort, pick } = useEffortPick(
    liveKey(task.id, tabId),
    now.start.effort,
    async (next) => {
      const { applied } = await model.client.request<{ applied: "now" | "after-turn" | "next-start" }>(
        /* act-ok: 1 engine chip holds the pick */
        "tab.setEngine",
        {
          taskId: task.id,
          tabId,
          effort: next,
          when: "after-turn",
        },
      )
      if (applied !== "now")
        toast(t(applied === "after-turn" ? "enginePick.doneQueued" : "enginePick.doneNext", { pick: next }))
      await loadSessionModel(model, task.id, tabId)
    },
    whyFailed,
  )
  const text = now.label || label
  const levels = now.row?.effortLevels
  return (
    <ChatChip
      title={`${t("enginePick.title")}: ${[text, effort].filter(Boolean).join(" · ")}`}
      label={
        <EngineChipLabel
          icon={now.row?.icon}
          text={text}
          level={effort}
          effort={
            !!levels?.length && (
              <EffortWord key={now.engine} wordClass="pl-1" levels={levels} value={effort} onStep={pick} />
            )
          }
        />
      }
      onOpen={() => void loadSessionModel(model, task.id, tabId)}
    >
      {(close) => <SessionEngine model={model} taskId={task.id} tabId={tabId} onDone={close} />}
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
  const stored = useStore(sessionModels)[key]?.effort ?? ""
  const { effort, pick } = useEffortPick(
    key,
    stored,
    async (next) => {
      /* act-ok: 1 engine chip holds the pick */
      const { applied } = await model.client.request<{ applied: "now" | "next-start" }>("bots.setEffort" as never, {
        ...target,
        effort: next,
      })
      if (applied !== "now") toast(t("enginePick.doneNext", { pick: next }))
      await loadSessionModel(model, task.id, tabId)
    },
    requestErrorText,
  )
  const levels = botRows(offer, runtime).find((e) => e.id === runtime.engineId)?.effortLevels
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
      title={[runtime.title || t("enginePick.title"), effort].filter(Boolean).join(" · ")}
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
          level={effort}
          effort={
            !!levels?.length && (
              <EffortWord key={runtime.engineId} wordClass="pl-1" levels={levels} value={effort} onStep={pick} />
            )
          }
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
