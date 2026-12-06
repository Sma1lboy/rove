import { IconPhone, IconPhoneEnd, IconX } from "@tabler/icons-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { type AppModel, selectedRow } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { Button } from "../ui/button.tsx"
import {
  CALL_ACTIONS,
  CALL_DID,
  CALL_EMPTY,
  CALL_ERROR,
  CALL_FOOT,
  CALL_HEAD,
  CALL_HEARD,
  CALL_INTERIM,
  CALL_LOG,
  CALL_METER,
  CALL_METER_FILL,
  CALL_PANEL,
  CALL_PENDING,
  CALL_REPLY,
  CALL_TITLE,
  callDot,
} from "../ui/call.ts"
import { RAIL_FOOT_ROW, RAIL_NAV_ICON, railNavRowClass } from "../ui/page.ts"
import { VoiceCall } from "./call.ts"

const POLL_MS = 1500
const HEARD = /^\[heard\] ([\s\S]*?)(?: \[viewing\] [\s\S]*)?$/

export const callOpen = createStore(false)
const assistant = createStore<string | null>(null)
let call: VoiceCall | null = null

interface Entry {
  readonly kind: "heard" | "reply" | "did"
  readonly text: string
}

interface HistoryReply {
  readonly history?: {
    readonly messages?: readonly {
      readonly role?: string
      readonly blocks?: readonly { type?: string; text?: string; name?: string; input?: { command?: unknown } }[]
    }[]
  }
}

function entriesOf(reply: HistoryReply): Entry[] {
  const out: Entry[] = []
  for (const message of reply.history?.messages ?? []) {
    for (const block of message.blocks ?? []) {
      if (block.type === "text" && typeof block.text === "string") {
        const heard = HEARD.exec(block.text.trim())
        if (message.role === "user") {
          if (heard) out.push({ kind: "heard", text: heard[1] })
        } else if (block.text.trim()) out.push({ kind: "reply", text: block.text.trim() })
      } else if (block.type === "tool_call" && message.role !== "user") {
        const command = block.input?.command
        out.push({ kind: "did", text: typeof command === "string" ? command.split("\n")[0] : (block.name ?? "") })
      }
    }
  }
  const first = out.findIndex((entry) => entry.kind === "heard")
  return first < 0 ? [] : out.slice(first)
}

async function ensureAssistant(model: AppModel): Promise<string> {
  const known = assistant.get()
  if (known) return known
  const { taskId } = await model.client.request<{ taskId: string }>("assistant.ensure", {})
  assistant.set(taskId)
  return taskId
}

const pending = createStore<readonly string[]>([])
const sendError = createStore<string | null>(null)

function callFor(model: AppModel): VoiceCall {
  call ??= new VoiceCall(model.client, async (text) => {
    pending.set([...pending.get(), text])
    sendError.set(null)
    try {
      const id = await ensureAssistant(model)
      const { taskId, tabId } = model.selection.get()
      const row = selectedRow(model.tasks.get(), taskId)
      const viewing =
        taskId && taskId !== id ? `task ${taskId}${tabId ? ` tab ${tabId}` : ""} "${row?.label ?? ""}"` : "none"
      const prompt = `[heard] ${text.replace(/\s+/g, " ")} [viewing] ${viewing}`
      await model.client.request("tab.send", { taskId: id, prompt, queue: true })
    } catch (err) {
      pending.set(pending.get().filter((said) => said !== text))
      sendError.set(err instanceof Error ? err.message : String(err))
    }
  })
  return call
}

export function startCall(model: AppModel): void {
  callOpen.set(true)
  void ensureAssistant(model).catch((err: unknown) => sendError.set(err instanceof Error ? err.message : String(err)))
  void callFor(model).start()
}

export function CallButton({ model }: { model: AppModel }) {
  useLocale()
  if (useStore(callOpen)) return null
  return (
    <div className={RAIL_FOOT_ROW}>
      <Button
        variant="row"
        className={`rail-nav-row ${railNavRowClass(false)}`}
        title={t("voice.call.start")}
        onClick={() => startCall(model)}
      >
        <IconPhone className={RAIL_NAV_ICON} aria-hidden="true" />
        <span>{t("voice.call.title")}</span>
      </Button>
    </div>
  )
}

function useTranscript(model: AppModel, taskId: string | null): Entry[] {
  const [entries, setEntries] = useState<Entry[]>([])
  useEffect(() => {
    if (!taskId) return
    let stopped = false
    // ponytail: polls the assistant's history; transcript.subscribe if the latency shows.
    const read = () =>
      model.client
        .request<HistoryReply>("output.read", { taskId, source: "history", limit: 40 })
        .then((reply) => {
          if (!stopped) setEntries(entriesOf(reply))
        })
        .catch(() => {})
    void read()
    const timer = window.setInterval(read, POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [model, taskId])
  return entries
}

export function CallPanel({ model }: { model: AppModel }) {
  useLocale()
  const open = useStore(callOpen)
  const voice = callFor(model)
  const view = useStore(voice.view)
  const taskId = useStore(assistant)
  const entries = useTranscript(model, open ? taskId : null)
  const waiting = useStore(pending)
  const failed = useStore(sendError)
  const on = view.phase === "starting" || view.phase === "listening"
  const log = useRef<HTMLDivElement>(null)

  const heard = new Set(entries.filter((e) => e.kind === "heard").map((e) => e.text))
  const unseen = waiting.filter((said) => !heard.has(said.replace(/\s+/g, " ")))
  if (unseen.length !== waiting.length) queueMicrotask(() => pending.set(unseen))

  useEffect(() => {
    if (!on) return
    const offActive = model.client.on("active-task", (data) => {
      const id = (data as { taskId?: unknown } | null)?.taskId
      if (typeof id === "string" && id !== assistant.get() && id !== model.selection.get().taskId) model.select(id)
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopPropagation()
      voice.hangUp()
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      offActive()
      window.removeEventListener("keydown", onKey, true)
    }
  }, [on, model, voice])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new line
  useLayoutEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [entries.length, unseen.length, view.interim])

  if (!open) return null
  const status =
    view.phase === "starting"
      ? t("voice.call.starting")
      : view.phase === "listening"
        ? view.speaking
          ? t("voice.call.hearing")
          : t("voice.call.listening")
        : t("voice.call.ended")
  const error =
    view.phase === "error"
      ? t("voice.call.micFailed", { error: view.error ?? "" })
      : failed
        ? t("voice.call.failed", { error: failed })
        : null
  return (
    <aside data-call-panel className={CALL_PANEL} aria-label={t("voice.call.title")}>
      <div className={CALL_HEAD}>
        <span className={callDot({ speaking: view.speaking, on })} />
        <span className={CALL_TITLE}>{t("voice.call.title")}</span>
        <span>{status}</span>
        {!on && (
          <Button
            variant="icon"
            title={t("voice.call.close")}
            aria-label={t("voice.call.close")}
            onClick={() => callOpen.set(false)}
          >
            <IconX />
          </Button>
        )}
      </div>
      <div className={CALL_LOG} ref={log}>
        {entries.length === 0 && unseen.length === 0 && <p className={CALL_EMPTY}>{t("voice.call.empty")}</p>}
        {entries.map((entry, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the log only grows at the end
          <div key={i} className={entry.kind === "heard" ? CALL_HEARD : entry.kind === "did" ? CALL_DID : CALL_REPLY}>
            {entry.kind === "did" ? `→ ${entry.text}` : entry.text}
          </div>
        ))}
        {unseen.map((said) => (
          <div key={said} className={CALL_PENDING} title={t("voice.call.sending")}>
            {said}
          </div>
        ))}
      </div>
      <div className={CALL_FOOT}>
        {on && <div className={CALL_INTERIM}>{view.speaking ? view.interim || "…" : ""}</div>}
        {error && <div className={CALL_ERROR}>{error}</div>}
        <div className={CALL_ACTIONS}>
          <span className={CALL_METER}>
            <i className={CALL_METER_FILL} style={{ transform: `scaleX(${on ? Math.min(1, view.level * 10) : 0})` }} />
          </span>
          {on ? (
            <Button
              variant="hangUp"
              title={t("voice.call.hangUp")}
              aria-label={t("voice.call.hangUp")}
              onClick={() => voice.hangUp()}
            >
              <IconPhoneEnd />
            </Button>
          ) : (
            <Button
              variant="callStart"
              title={t("voice.call.again")}
              aria-label={t("voice.call.again")}
              onClick={() => startCall(model)}
            >
              <IconPhone />
            </Button>
          )}
        </div>
      </div>
    </aside>
  )
}
