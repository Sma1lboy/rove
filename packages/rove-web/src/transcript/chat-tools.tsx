import { ChatChip, PickerMenu, pickerOptionId } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type KeyboardEvent, type RefObject, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../bots/bots.ts"
import { DRAFT_TAB } from "../bots/conversations/conversations.ts"
import { DraftEngineChip } from "../bots/conversations/draft-engine.tsx"
import { useMentionItems } from "../bots/conversations/mention-menu.tsx"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import { caretPoint } from "../lib/caret.ts"
import { once } from "../lib/press/once.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { ChipPopover, ChoiceMenu } from "../new-session/new-session-menus.tsx"
import { useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { toast } from "../ui.ts"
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
import { screenFacts } from "./screen-chat.ts"

const SHIFT_TAB = "\x1b[Z"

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
          void once(
            `mode:${task.id}/${tabId}`,
            "",
            () => model.client.request("term.input", { stream: streamKey(task.id, tabId), data: SHIFT_TAB }),
            { silent: true },
          ).catch((e) => toast(requestErrorText(e), "error"))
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
  if (tabId === DRAFT_TAB) return <DraftEngineChip model={model} task={task} />
  return (
    <>
      {(engine || chatsAsBot(task)) && <ChatEngineChip model={model} task={task} tabId={tabId} label={engine} />}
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
  insert?: (item: PickerItem) => string | undefined
  refs?: "only" | "first"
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
  const hit = o.on && (task || o.members) ? pickerTrigger(text, caret, o.refs !== undefined) : null
  const trigger: PickerTrigger | null = (o.members || o.refs === "only") && hit?.kind === "slash" ? null : hit
  const token = trigger ? `${trigger.kind}:${trigger.from}` : null
  const open = trigger !== null && token !== dismissed
  const kind = open ? trigger.kind : null
  const protocol = task?.engine?.protocol
  const taskId = task?.id
  const refs = useMentionItems(model, task, o.refs && kind === "at" ? (trigger?.query ?? null) : null)
  const data = usePickerData(model, taskId, protocol, o.refs === "only" ? null : kind)

  // biome-ignore lint/correctness/useExhaustiveDependencies: the trigger is its kind, start and query
  const items = useMemo(() => {
    if (!open || !trigger) return []
    if (o.members)
      return o.members.filter((m) => `${m.name} ${m.note ?? ""}`.toLowerCase().includes(trigger.query.toLowerCase()))
    if (o.refs && trigger.kind === "at")
      return [
        ...refs,
        ...pickerItems(trigger, { ...data, sessions: [] })
          .slice(0, trigger.query ? undefined : 4)
          .map((file) => ({ ...file, lead: <Mark is="file" key="file" /> })),
      ]
    const sessions = (tasks ?? [])
      .filter((row) => row.id !== taskId && !row.deleting)
      .map((row) => ({ id: row.id, label: row.label }))
    return pickerItems(trigger, { ...data, sessions })
  }, [open, trigger?.kind, trigger?.from, trigger?.query, data.commands, data.files, tasks, taskId, o.members, refs])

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
  const landing = useRef<number | null>(null)
  useLayoutEffect(() => {
    const to = landing.current
    if (to === null) return
    landing.current = null
    o.field.current?.focus()
    o.field.current?.setSelectionRange(to, to)
  })
  const accept = (item: PickerItem) => {
    if (!trigger) return
    const next = applyPick(text, caret, trigger, o.insert?.(item) ?? item.insert)
    o.setText(next.text)
    setCaret(next.caret)
    landing.current = next.caret
  }
  const waits = data.loading && at === 0 && refs.length === 0
  const enter = useHeldEnter(`${token}\0${caret}\0${text}`, waits, (_, held) => {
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
    if (picks && waits) {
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
      anchor={
        o.members || (o.refs && trigger.kind === "at")
          ? () => caretPoint(o.field.current as HTMLTextAreaElement, trigger.from)
          : undefined
      }
      wide={o.refs !== undefined}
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
