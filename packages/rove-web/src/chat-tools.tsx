import { IconBolt, IconHandStop, IconListCheck, IconPencilCheck, IconShieldOff } from "@tabler/icons-react"
import { type KeyboardEvent, type RefObject, useCallback, useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { isBot } from "./bots.ts"
import { ChatEngineChip } from "./chat-engine-chip.tsx"
import {
  type PickerCommand,
  type PickerItem,
  type PickerTrigger,
  applyPick,
  pickerItems,
  pickerTrigger,
} from "./chat-picker.ts"
import { everyVisible } from "./every-visible.ts"
import { headlessLive, liveKey, modeName, nextMode } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import type { AppModel } from "./model.ts"
import { screenFacts } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { streamKey } from "./term-contract.ts"
import { parseNotice } from "./transcript-data.ts"
import { useNoticeLabel } from "./transcript-parts.tsx"
import { toast } from "./ui.ts"
import { ChatChip, ContextRing, PickerMenu, QueueRows } from "./ui/chat-composer.tsx"

const QUEUE_POLL_MS = 4_000
const SHIFT_TAB = "\x1b[Z"

export interface QueueItem {
  readonly id: string
  readonly tabId: string
  readonly text: string
}

export function useQueue(model: AppModel, taskId: string, tabId: string, cue: unknown, on: boolean) {
  const [items, setItems] = useState<readonly QueueItem[]>([])
  const refresh = useCallback(async () => {
    if (!on) return
    await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId }).then(
      (reply) => setItems((reply.items ?? []).filter((item) => item.tabId === tabId)),
      () => {},
    )
  }, [model, taskId, tabId, on])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status, the sign that a held prompt may have gone in
  useEffect(() => {
    void refresh()
  }, [refresh, cue])
  const holding = items.length > 0
  useEffect(() => (holding ? everyVisible(QUEUE_POLL_MS, () => void refresh()) : undefined), [holding, refresh])
  const cancel = async (id: string): Promise<boolean> => {
    const reply = await model.client.request<{ cancelled?: boolean }>("queue.cancel", { id }).catch((e) => {
      toast(String(e), "error")
      return null
    })
    await refresh()
    return reply?.cancelled === true
  }
  return { items, refresh, cancel }
}

export function QueueList(props: {
  items: readonly QueueItem[]
  onEdit: (item: QueueItem) => void
  onRemove: (item: QueueItem) => void
}) {
  const label = useNoticeLabel()
  const sent = new Map(props.items.map((item) => [item.id, parseNotice(item.text)]))
  const from = (item: QueueItem) => sent.get(item.id) ?? null
  return (
    <QueueRows
      {...props}
      items={props.items.map((item) => ({ ...item, text: from(item)?.summary ?? item.text }))}
      tag={(item) => {
        const notice = from(item)
        return notice ? label(notice) : t("chatbar.queued")
      }}
      fixed={(item) => from(item) !== null}
      editLabel={t("chatbar.queueEdit")}
      removeLabel={t("chatbar.queueRemove")}
    />
  )
}

const ESC = "\x1b"
const RECLAIM_MS = 4_000
const QUIET_MS = 1_200
const STEP_MS = 150
const pause = (ms: number) => new Promise((done) => window.setTimeout(done, ms))

export async function reclaimStopped(model: AppModel, taskId: string, tabId: string): Promise<string | null> {
  if (headlessLive.get()[liveKey(taskId, tabId)]) return null
  const facts = () => screenFacts.get()[`${taskId}/${tabId}`]
  const key = (data: string) => model.client.request("term.input", { stream: streamKey(taskId, tabId), data })
  let quiet = 0
  for (let waited = 0; waited < RECLAIM_MS; waited += STEP_MS) {
    await pause(STEP_MS)
    const now = facts()
    if (!now || now.working) continue
    if (now.draft === "") {
      quiet += STEP_MS
      if (quiet >= QUIET_MS) return null
      continue
    }
    const text = now.draft
    await key(ESC)
    await pause(STEP_MS)
    await key(ESC)
    for (let cleared = 0; cleared < QUIET_MS; cleared += STEP_MS) {
      await pause(STEP_MS)
      if (facts()?.draft === "") return text
    }
    return null
  }
  return null
}

function useContextPercent(model: AppModel, taskId: string, tabId: string, cue: unknown): number | null {
  const [percent, setPercent] = useState<number | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status: occupancy moves once a turn
  useEffect(() => {
    let live = true
    model.client
      .request<{ meter: { percent: number | null } | null }>("context.usage", { taskId, tabId, probe: true })
      .then(
        (reply) => live && setPercent(reply.meter?.percent ?? null),
        () => {},
      )
    return () => {
      live = false
    }
  }, [model, taskId, tabId, cue])
  return percent
}

const MODE_ICON = {
  ask: IconHandStop,
  acceptEdits: IconPencilCheck,
  plan: IconListCheck,
  auto: IconBolt,
  bypass: IconShieldOff,
} as const

export function ModeChip({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const live = useStore(headlessLive)[liveKey(task.id, tabId)]
  const headless = live?.mode
  const seen = useStore(screenFacts)[`${task.id}/${tabId}`]?.mode
  const [want, setWant] = useState<typeof headless | null>(null)
  useEffect(() => {
    if (want && want === headless) setWant(null)
  }, [want, headless])
  const mode = headless ? modeName(want ?? headless) : seen
  if (!mode) return null
  const modeLabel = t(`chatbar.mode.${mode}`)
  const ModeIcon = MODE_ICON[mode]
  return (
    <ChatChip
      icon={<ModeIcon stroke={1.75} aria-hidden="true" />}
      label={modeLabel}
      title={t("chatbar.modeSwitch", { mode: modeLabel })}
      part={`composer-mode-${mode}`}
      onClick={() => {
        const next = headless ? nextMode(want ?? headless, live?.modes) : null
        if (next) setWant(next)
        void (
          next
            ? model.client.request("live.control", { taskId: task.id, tabId, op: "mode", mode: next })
            : model.client.request("term.input", { stream: streamKey(task.id, tabId), data: SHIFT_TAB })
        ).catch((e) => {
          setWant(null)
          toast(String(e), "error")
        })
      }}
    />
  )
}

export function EngineChips({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const percent = useContextPercent(model, task.id, tabId, task.tabStatus?.[tabId]?.kind)
  const engine = task.model || task.engine?.name || ""
  return (
    <>
      {(engine || isBot(task)) && <ChatEngineChip model={model} task={task} tabId={tabId} label={engine} />}
      {percent !== null && (
        <ContextRing
          percent={percent}
          label={t("chatbar.context", { percent: Math.round(percent) })}
          onClick={() => void import("./panel-state.ts").then((panels) => panels.launchPanel(task.id, "quota"))}
        />
      )}
    </>
  )
}

interface PickerData {
  readonly commands: readonly PickerCommand[]
  readonly files: readonly string[]
}
const NO_DATA: PickerData = { commands: [], files: [] }

export function useChatPicker(o: {
  model: AppModel
  task: TaskRow | undefined
  on: boolean
  text: string
  setText: (text: string) => void
  field: RefObject<HTMLTextAreaElement | null>
}) {
  const { model, task, text } = o
  const [caret, setCaret] = useState(-1)
  const [cursor, setCursor] = useState({ of: "", at: 0 })
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [data, setData] = useState<PickerData>(NO_DATA)
  const tasks = useStore(model.tasks)?.tasks
  const trigger: PickerTrigger | null = o.on && task ? pickerTrigger(text, caret) : null
  const token = trigger ? `${trigger.kind}:${trigger.from}` : null
  const open = trigger !== null && token !== dismissed
  const kind = open ? trigger.kind : null
  const protocol = task?.engine?.protocol
  const taskId = task?.id

  useEffect(() => {
    if (kind === null || !taskId) return
    let live = true
    if (kind === "slash") {
      model.client.request<{ commands: PickerCommand[] }>("commands.list", { taskId, protocol }).then(
        (reply) => live && setData((prev) => ({ ...prev, commands: reply.commands })),
        () => {},
      )
    } else {
      model.client.request<{ files: string[] }>("files.list", { taskId }).then(
        (reply) => live && setData((prev) => ({ ...prev, files: reply.files })),
        () => {},
      )
    }
    return () => {
      live = false
    }
  }, [model, taskId, protocol, kind])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the trigger is its kind, start and query
  const items = useMemo(() => {
    if (!open || !trigger) return []
    const sessions = (tasks ?? [])
      .filter((row) => row.id !== taskId && !row.deleting)
      .map((row) => ({ id: row.id, label: row.label }))
    return pickerItems(trigger, { ...data, sessions })
  }, [open, trigger?.kind, trigger?.from, trigger?.query, data, tasks, taskId])

  const of = `${token}:${trigger?.query ?? ""}`
  const at = cursor.of === of ? Math.min(cursor.at, Math.max(0, items.length - 1)) : 0
  useEffect(() => {
    if (token === null) setDismissed(null)
  }, [token])
  const track = (el: HTMLTextAreaElement) => setCaret(el.selectionStart ?? el.value.length)
  const accept = (item: PickerItem) => {
    if (!trigger) return
    const next = applyPick(text, caret, trigger, item.insert)
    o.setText(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      o.field.current?.focus()
      o.field.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || composing(e)) return false
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      setDismissed(token)
      return true
    }
    if (items.length === 0) return false
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const step = e.key === "ArrowDown" ? 1 : -1
      setCursor({ of, at: (at + step + items.length) % items.length })
      return true
    }
    if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
      const item = items[at]
      if (!item) return false
      e.preventDefault()
      accept(item)
      return true
    }
    return false
  }
  const menu = open && (
    <PickerMenu
      rows={items.map((item, i) => ({
        key: item.key,
        head: item.group !== items[i - 1]?.group ? t(`chatbar.pick.${item.group}`) : undefined,
        name: item.name,
        note: item.builtin ? t(`chatbar.command.${item.name.slice(1)}`) : (item.note ?? ""),
        session: item.group === "session",
      }))}
      at={at}
      empty={t("chatbar.pick.none")}
      onHover={(i) => setCursor({ of, at: i })}
      onPick={(i) => {
        const item = items[i]
        if (item) accept(item)
      }}
    />
  )
  return { menu, onKeyDown, track, blur: () => setCaret(-1) }
}
