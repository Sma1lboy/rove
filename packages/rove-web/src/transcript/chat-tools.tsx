import { ChatChip, PickerMenu, QueueRows, pickerOptionId } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, type RefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import type { TabStatus, TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import { caretPoint } from "../lib/caret.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { ChipPopover, ChoiceMenu } from "../new-session/new-session-menus.tsx"
import { useSelector, useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { draftKey, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { toast } from "../ui.ts"
import { quoteOf } from "./attachments.tsx"
import { ChatEngineChip } from "./chat-engine-chip.tsx"
import {
  type PickerCommand,
  type PickerItem,
  type PickerTrigger,
  applyPick,
  pickerItems,
  pickerTrigger,
} from "./chat-picker.ts"
import { ContextRingChip } from "./context/context-popover.tsx"
import { type ModeWant, headlessLive, liveKey, modeName, modeVerdict, wantMode } from "./headless-live.ts"
import { useNoticeLabel } from "./notice-label.ts"
import { type Unsent, outbox, queueRead } from "./outbox.tsx"
import { clearAside, isPlaced } from "./rewind/set-aside.ts"
import { hasLiveScreen, screenFacts } from "./screen-chat.ts"
import { parseNotice } from "./transcript-data.ts"

const QUEUE_POLL_MS = 4_000
const SHIFT_TAB = "\x1b[Z"

export interface QueueItem {
  readonly id: string
  readonly tabId: string
  readonly pending?: boolean
  readonly text: string
  readonly waits?: string
}

const NAMED_WAITS = ["answer", "limit", "engine", "unsure", "aside", "quiet", "sending"]

const waitText = ({ waits = "" }: QueueItem): string =>
  t(NAMED_WAITS.includes(waits) ? `chatbar.queued${waits.charAt(0).toUpperCase()}${waits.slice(1)}` : "chatbar.queued")

export function useQueue(model: AppModel, taskId: string, tabId: string, status: TabStatus | undefined, asks: boolean) {
  const key = liveKey(taskId, tabId)
  const local = useSelector(outbox, (all) => all[key])
  const held = (local ?? []).filter((item) => item.hold && !item.failed)
  const waiting = held.some((item) => !item.queueId)
  const acknowledged = held.map((item) => item.queueId).join(",")
  const revision = useRef(0)
  const [missed, setMissed] = useState<unknown>(null)
  const unread = missed instanceof BridgeRequestError
  const [{ items, accepted }, setQueue] = useState<{ items: readonly QueueItem[]; accepted: readonly Unsent[] }>({
    items: [],
    accepted: [],
  })
  useEffect(() => queueRead(key, accepted), [key, accepted])
  const refresh = useCallback(async () => {
    const seen = outbox.get()[key] ?? []
    if (seen.some((item) => item.hold && !item.failed && !item.queueId)) return
    const request = ++revision.current
    await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId }).then(
      (reply) => {
        if (request !== revision.current) return
        setMissed(null)
        const own = (reply.items ?? []).filter((item) => item.tabId === tabId)
        for (const item of own) if (isPlaced(taskId, item)) clearAside(model, taskId, item.id)
        setQueue({
          items: own,
          accepted: seen.filter((item) => item.queueId),
        })
      },
      (err) => {
        if (request === revision.current) setMissed(err)
      },
    )
  }, [model, taskId, tabId, key])
  const { kind, queue: stamp } = status ?? {}
  const shown = useRef(false)
  shown.current = items.length > 0 || missed !== null
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new status is the sign that a held prompt may have gone in
  useEffect(() => {
    if (stamp !== "" || shown.current) void refresh()
  }, [refresh, kind, stamp])
  useEffect(() => {
    if (acknowledged && !waiting) void refresh()
  }, [acknowledged, waiting, refresh])
  const watch = asks || (kind !== undefined && kind !== "idle" && kind !== "unseen")
  const holding = missed !== null || (stamp === undefined && (items.length > 0 || held.length > 0 || watch))
  useEffect(() => (holding ? everyVisible(QUEUE_POLL_MS, () => void refresh()) : undefined), [holding, refresh])
  const cancel = async (id: string): Promise<boolean> => {
    const reply = await model.client
      .request<{ cancelled?: boolean; reason?: string }>("queue.cancel", { id, taskId })
      .catch((e) => {
        toast(requestErrorText(e), "error")
        return null
      })
    if (reply && !reply.cancelled)
      toast(t(reply.reason === "not-found" ? "chatbar.queueGone" : "chatbar.queuePasting"), "error")
    await refresh()
    return reply?.cancelled === true
  }
  const send = async (id: string) => {
    const reply = await model.client
      .request<{ sending?: boolean; reason?: string }>("queue.send", { id, taskId })
      .catch((e) => {
        toast(requestErrorText(e), "error")
        return null
      })
    if (reply?.sending === false)
      toast(t(reply.reason === "not-found" ? "chatbar.queueGone" : "chatbar.queueStillWaits"), "error")
    await refresh()
  }
  const optimistic = held
    .filter((item) => !items.some((row) => row.id === item.queueId))
    .map((item) => ({ id: item.queueId ?? `pending-${item.id}`, tabId, text: item.text, pending: !item.queueId }))
  return { items: [...items.filter((item) => !isPlaced(taskId, item)), ...optimistic], unread, cancel, send, refresh }
}

const RELAYED = /^\s*\[rove /i

export async function reclaimQueued(model: AppModel, taskId: string, tabId: string): Promise<void> {
  const { items = [] } = await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId })
  const box = draftKey(taskId, tabId)
  const own = items.filter(
    (item) => item.tabId === tabId && item.waits !== "unsure" && item.waits !== "aside" && !RELAYED.test(item.text),
  )
  for (const { id, text } of own.reverse()) {
    const reply = await model.client.request<{ cancelled?: boolean }>("queue.cancel", { id, taskId }).catch(() => null)
    if (reply?.cancelled) setDraft(box, [text, getDraft(box)].filter(Boolean).join("\n"))
  }
}

export function QueueList(props: {
  items: readonly QueueItem[]
  unread: boolean
  onEdit: (item: QueueItem) => void
  onRemove: (item: QueueItem) => void
  onNow: (item: QueueItem) => void
}) {
  const label = useNoticeLabel()
  const sent = new Map(props.items.map((item) => [item.id, parseNotice(item.text)]))
  const from = (item: QueueItem) => sent.get(item.id) ?? null
  return (
    <>
      {props.unread && (
        <output className="block basis-full px-3 py-1 font-sans text-meta text-warning">
          {t("chatbar.queueUnread")}
        </output>
      )}
      <QueueRows
        items={props.items.map((item) => ({ ...item, text: from(item)?.summary ?? quoteOf(item) }))}
        tag={(item) => {
          const notice = from(item)
          if (item.waits !== "unsure" && item.waits !== "quiet") return notice ? label(notice) : waitText(item)
          return (
            <span className={item.waits === "unsure" ? "text-warning" : ""}>
              {[notice && label(notice), waitText(item)].filter(Boolean).join(" · ")}
            </span>
          )
        }}
        fixed={(item) => item.pending || (item.waits !== "unsure" && from(item) !== null)}
        onEdit={(item) => props.onEdit(props.items.find((one) => one.id === item.id) ?? item)}
        onRemove={props.onRemove}
        onNow={props.onNow}
        canNow={(item) => item.waits === "quiet"}
        nowLabel={t("chatbar.queueSendQuiet")}
        editLabel={t("chatbar.queueEdit")}
        removeLabel={t("chatbar.queueRemove")}
      />
    </>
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
  if (!hasLiveScreen(model, taskId, tabId) && !facts()) return null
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

const MODE_ICON = {
  ask: "hand-stop",
  acceptEdits: "pencil-check",
  plan: "list-check",
  auto: "bolt",
  bypass: "shield-off",
} as const

const MODE_REPLY_MS = 6_000

export function ModeChip({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const live = useStore(headlessLive)[liveKey(task.id, tabId)]
  const seen = useStore(screenFacts)[`${task.id}/${tabId}`]?.mode
  const [want, setWant] = useState<ModeWant | null>(null)
  const real = live?.mode ? modeName(live.mode) : null
  const verdict = live ? modeVerdict(want, live) : null
  const failed = verdict?.state === "failed" ? verdict.message : null
  useEffect(() => {
    if (verdict?.state === "done") setWant(null)
  }, [verdict?.state])
  useEffect(() => {
    if (failed === null || !real) return
    setWant(null)
    toast(t("chatbar.modeFailed", { mode: t(`chatbar.mode.${real}`), reason: failed }), "error")
  }, [failed, real])
  useEffect(() => {
    if (!want) return
    const timer = window.setTimeout(() => {
      setWant(null)
      if (real) toast(t("chatbar.modeNoReply", { mode: t(`chatbar.mode.${real}`) }), "error")
    }, MODE_REPLY_MS)
    return () => window.clearTimeout(timer)
  }, [want, real])
  const mode = live?.mode ? modeName(want?.mode ?? live.mode) : seen
  if (!mode) return null
  const modeLabel = t(`chatbar.mode.${mode}`)
  const title = t("chatbar.modeSwitch", { mode: modeLabel })
  const part = `composer-mode-${mode}`
  const icon = <Icon name={MODE_ICON[mode]} size="md" />
  if (!live?.mode)
    return (
      <ChatChip
        icon={icon}
        label={modeLabel}
        title={title}
        part={part}
        onClick={() =>
          void model.client
            .request("term.input", { stream: streamKey(task.id, tabId), data: SHIFT_TAB })
            .catch((e) => toast(requestErrorText(e), "error"))
        }
      />
    )
  const current = want?.mode ?? live.mode
  return (
    <ChipPopover
      field="chat-mode"
      part={part}
      chat
      sans
      title={title}
      label={
        <>
          {icon}
          <span className="sr-only">{modeLabel}</span>
        </>
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("chatbar.modeHeading")}
          digits
          options={live.modes.map((id) => {
            const name = modeName(id)
            const locked = id !== live.mode && (live.lockedModes ?? []).includes(id)
            return {
              id,
              label: t(`chatbar.mode.${name}`),
              detail: locked ? t("chatbar.modeLocked") : t(`chatbar.modeNote.${name}`),
              mark: <Icon name={MODE_ICON[name]} size="md" className="block" />,
              disabled: locked,
            }
          })}
          value={current}
          onPick={(id) => {
            close()
            const next = live.modes.find((m) => m === id)
            if (!next || next === current) return
            setWant(wantMode(next, live))
            model.client.request("live.control", { taskId: task.id, tabId, op: "mode", mode: next }).catch((e) => {
              setWant(null)
              toast(e instanceof Error ? e.message : String(e), "error")
            })
          }}
        />
      )}
    </ChipPopover>
  )
}

export function EngineChips({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const engine = task.model || task.engine?.name || ""
  return (
    <>
      {(engine || isBot(task)) && <ChatEngineChip model={model} task={task} tabId={tabId} label={engine} />}
      <ContextRingChip key={tabId} model={model} task={task} tabId={tabId} />
    </>
  )
}

interface PickerData {
  readonly commands: readonly PickerCommand[]
  readonly files: readonly string[]
}
const NO_DATA: PickerData = { commands: [], files: [] }
type PickerLists = { readonly of: string } & { readonly [list in keyof PickerData]?: PickerData[list] }

function usePickerData(
  model: AppModel,
  taskId: string | undefined,
  protocol: string | undefined,
  kind: PickerTrigger["kind"] | null,
): PickerData & { readonly loading: boolean } {
  const of = `${taskId}\0${protocol}`
  const [lists, setLists] = useState<PickerLists>({ of })
  useEffect(() => {
    if (kind === null || !taskId) return
    let live = true
    const put = (next: Partial<PickerData>, failed = false) => {
      if (!live) return
      setLists((prev) => {
        const had = prev.of === of ? prev : { of }
        return failed ? { ...next, ...had } : { ...had, ...next }
      })
    }
    if (kind === "slash") {
      model.client.request<{ commands: PickerCommand[] }>("commands.list", { taskId, protocol }).then(
        ({ commands }) => put({ commands }),
        () => put({ commands: [] }, true),
      )
    } else {
      model.client.request<{ files: string[] }>("files.list", { taskId }).then(
        ({ files }) => put({ files }),
        () => put({ files: [] }, true),
      )
    }
    return () => {
      live = false
    }
  }, [model, taskId, protocol, kind, of])
  const mine = lists.of === of ? lists : null
  const loading = kind !== null && !!taskId && !(mine && (kind === "slash" ? "commands" : "files") in mine)
  return { commands: mine?.commands ?? NO_DATA.commands, files: mine?.files ?? NO_DATA.files, loading }
}

function toPickerRows(items: readonly PickerItem[], hasMembers: boolean) {
  return items.map((item, i) => ({
    key: item.key,
    head: hasMembers ? undefined : item.group !== items[i - 1]?.group ? t(`chatbar.pick.${item.group}`) : undefined,
    name: item.name,
    note: item.builtin ? t(`chatbar.command.${item.name.slice(1)}`) : (item.note ?? ""),
    session: item.group === "session",
    lead: item.lead,
    trail: item.trail,
    dim: item.dim,
  }))
}

export function useChatPicker(o: {
  model: AppModel
  task: TaskRow | undefined
  members?: readonly PickerItem[]
  insert?: (item: PickerItem) => string
  on: boolean
  text: string
  setText: (text: string) => void
  field: RefObject<HTMLTextAreaElement | null>
}) {
  const { model, task, text } = o
  const [caret, setCaret] = useState(-1)
  const [cursor, setCursor] = useState({ of: "", at: 0 })
  const [dismissed, setDismissed] = useState<string | null>(null)
  const tasks = useStore(model.tasks)?.tasks
  const hit = o.on && (task || o.members) ? pickerTrigger(text, caret) : null
  const trigger: PickerTrigger | null = o.members && hit?.kind === "slash" ? null : hit
  const token = trigger ? `${trigger.kind}:${trigger.from}` : null
  const open = trigger !== null && token !== dismissed
  const kind = open ? trigger.kind : null
  const protocol = task?.engine?.protocol
  const taskId = task?.id
  const data = usePickerData(model, taskId, protocol, kind)

  // biome-ignore lint/correctness/useExhaustiveDependencies: the trigger is its kind, start and query
  const items = useMemo(() => {
    if (!open || !trigger) return []
    if (o.members)
      return o.members.filter((m) => `${m.name} ${m.note ?? ""}`.toLowerCase().includes(trigger.query.toLowerCase()))
    const sessions = (tasks ?? [])
      .filter((row) => row.id !== taskId && !row.deleting)
      .map((row) => ({ id: row.id, label: row.label }))
    return pickerItems(trigger, { ...data, sessions })
  }, [open, trigger?.kind, trigger?.from, trigger?.query, data.commands, data.files, tasks, taskId, o.members])

  const of = `${token}:${trigger?.query ?? ""}`
  const at = cursor.of === of ? Math.min(cursor.at, Math.max(0, items.length - 1)) : 0
  useEffect(() => {
    if (token === null) setDismissed(null)
  }, [token])
  const listId = useId()
  const active = open && items.length > 0 ? pickerOptionId(listId, at) : null
  useEffect(() => {
    const el = o.field.current
    if (!el) return
    if (open) el.setAttribute("aria-controls", listId)
    else el.removeAttribute("aria-controls")
    el.setAttribute("aria-autocomplete", "list")
    if (active) el.setAttribute("aria-activedescendant", active)
    else el.removeAttribute("aria-activedescendant")
  }, [o.field, open, active, listId])
  const track = (el: HTMLTextAreaElement) => setCaret(el.selectionStart ?? el.value.length)
  const accept = (item: PickerItem) => {
    if (!trigger) return
    const next = applyPick(text, caret, trigger, o.insert?.(item) ?? item.insert)
    o.setText(next.text)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      o.field.current?.focus()
      o.field.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  const enter = useHeldEnter(`${token}\0${caret}\0${text}`, data.loading && at === 0, (_, held) => {
    const item = items[held ? 0 : at]
    if (item) accept(item)
  })
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || composing(e)) return false
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      setDismissed(token)
      return true
    }
    const picks = (e.key === "Enter" && !e.shiftKey) || e.key === "Tab"
    if (picks && data.loading && at === 0) {
      e.preventDefault()
      enter()
      return true
    }
    if (items.length === 0) return false
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const step = e.key === "ArrowDown" ? 1 : -1
      setCursor({ of, at: (at + step + items.length) % items.length })
      return true
    }
    if (!picks) return false
    e.preventDefault()
    enter()
    return true
  }
  const menu = open && (
    <PickerMenu
      id={listId}
      rows={toPickerRows(items, Boolean(o.members))}
      anchor={o.members && trigger ? () => caretPoint(o.field.current as HTMLTextAreaElement, trigger.from) : undefined}
      at={at}
      empty={t("chatbar.pick.none")}
      onHover={(i) => setCursor({ of, at: i })}
      onPick={(i) => {
        const item = items[i]
        if (item) accept(item)
      }}
    />
  )
  const openAt = (position: number) => {
    setDismissed(null)
    setCaret(position)
  }
  return { menu, onKeyDown, track, openAt, blur: () => setCaret(-1) }
}
