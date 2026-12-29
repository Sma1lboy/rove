import { handoffOf } from "@sma1lboy/rove-client/lib/inbox.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { focusAfterPress } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import { Arrive, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { GateRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { focusAfterText } from "../keys/esc-interrupt.ts"
import { isTouch } from "../keys/key-hints.ts"
import { useEveryRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { expandDraft } from "../review/link-badges.tsx"
import { draftKey, getDraft, leftAfterSend, setDraft, subscribeDrafts } from "../terminal/composer/term-drafts.ts"
import { MENU_KEYS } from "../terminal/term-keys.ts"
import { usePromptField } from "../transcript/prompt-field.ts"
import {
  PEEK,
  PEEK_CHOICES,
  PEEK_CONTEXT,
  PEEK_FIELD,
  PEEK_HANDOFF,
  PEEK_HANDOFF_LABEL,
  PEEK_HANDOFF_STATS,
  PEEK_HANDOFF_SUMMARY,
  PEEK_QUESTION,
  PEEK_REPLY,
  PEEK_TAIL,
} from "../ui/pages/inbox-peek.ts"
import { TONE } from "../ui/status/tone.ts"
import { GateChoices, GateContext, GateFace, GateHead, useGateSteps } from "./gate-asks.tsx"
import { gateDraftKey, pressKeys, readTail, sendReply } from "./inbox-peek.ts"
import { PEEK_LINES, type PeekTail, nextPeekTail } from "./inbox.ts"
import { OwedAnswer } from "./owed-answer.tsx"

const REFRESH_MS = 2000
const AFTER_SEND_MS = 600
const BOTTOM_SLACK_PX = 24

export type PeekMode = "reply" | "menu" | "gate" | "owed" | "readonly"

function sameTail(a: PeekTail, b: PeekTail): boolean {
  if (a === b) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function useTail(model: AppModel, taskId: string, tabId: string | null): { lines: PeekTail; readSoon: () => void } {
  const [lines, setLines] = useState<PeekTail>(null)
  const [tick, setTick] = useState(0)
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!asked) return
    const timer = window.setTimeout(() => setTick(asked), AFTER_SEND_MS)
    return () => window.clearTimeout(timer)
  }, [asked])
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick is a trigger the body doesn't read
  useEffect(() => {
    if (!tabId) return
    let live = true
    let timer = 0
    const poll = async () => {
      if (typeof document !== "undefined" && document.hidden) return
      try {
        const next = await readTail(model.client, taskId, tabId)
        if (live) setLines((cur) => (sameTail(cur, next) ? cur : next))
      } catch {
        if (live) setLines((cur) => nextPeekTail(cur, "failed"))
      }
      if (live) timer = window.setTimeout(poll, REFRESH_MS)
    }
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer)
        timer = 0
        return
      }
      window.clearTimeout(timer)
      void poll()
    }
    document.addEventListener("visibilitychange", onVisibility)
    void poll()
    return () => {
      live = false
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [model, taskId, tabId, tick])
  return { lines, readSoon: () => setAsked((n) => n + 1) }
}

function PeekHandoff({ model, taskId }: { model: AppModel; taskId: string }) {
  const task = useEveryRow(model).find((row) => row.id === taskId)
  const changes = task?.changes && !("unreadable" in task.changes) ? task.changes : null
  const handoff = handoffOf(task?.report, task?.pr, changes)
  if (!handoff) return null
  const { summary, added, deleted, files } = handoff
  return (
    <p className={PEEK_HANDOFF} data-peek-handoff="">
      <span className={PEEK_HANDOFF_LABEL}>{t(summary ? "inbox.delivered" : "inbox.changed")}</span>
      <span className={PEEK_HANDOFF_SUMMARY} title={task?.report?.summary}>
        <Swap on={summary}>{summary}</Swap>
      </span>
      <Swap on={`${added}/${deleted}/${files}`} className={PEEK_HANDOFF_STATS}>
        {added > 0 && <span className={TONE.added}>+{added}</span>}
        {deleted > 0 && <span className={TONE.removed}>−{deleted}</span>}
        {files > 0 && <span>{files === 1 ? t("inbox.oneFile") : t("inbox.files", { count: files })}</span>}
      </Swap>
    </p>
  )
}

export function InboxPeek(props: {
  model: AppModel
  taskId: string
  tabId: string | null
  mode: PeekMode
  gates?: readonly GateRow[]
  onOpenTab: () => void
  onReplied: () => void
}) {
  useLocale()
  const { model, taskId, tabId, mode } = props
  const field = useRef<HTMLTextAreaElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const steps = useGateSteps(model, props.gates ?? [], () => focusAfterPress(field.current, body.current, isTouch()))
  const gate = steps.current
  const { lines, readSoon } = useTail(model, taskId, tabId)
  const tail = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)
  const key = mode === "gate" && gate ? gateDraftKey(gate.id) : draftKey(taskId, tabId ?? "")
  const readDraft = () => getDraft(key)
  const text = useSyncExternalStore(subscribeDrafts, readDraft, readDraft)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (field.current && mode === "reply") focusAfterText(field.current)
  }, [mode])

  // biome-ignore lint/correctness/useExhaustiveDependencies: lines is the trigger
  useEffect(() => {
    const el = tail.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [lines])

  useEffect(() => {
    const fold = body.current?.parentElement
    if (!fold) return
    const grown = new ResizeObserver(() => {
      if (document.activeElement === field.current) field.current?.scrollIntoView({ block: "nearest" })
    })
    grown.observe(fold)
    return () => grown.disconnect()
  }, [])

  const run = async (act: () => Promise<boolean>) => {
    setBusy(true)
    const done = await act()
    setBusy(false)
    if (done) readSoon()
    return done
  }
  const submit = async () => {
    const prompt = expandDraft(text).trim()
    if (!prompt || busy) return
    let replied = false
    const sent = await run(async () => {
      if (mode === "gate" && gate) return steps.answer({ text: prompt })
      const reply = tabId ? await sendReply(model, taskId, tabId, prompt) : null
      replied = reply === "sent"
      return reply !== null
    })
    if (sent) setDraft(key, leftAfterSend(getDraft(key), text))
    if (replied) props.onReplied()
  }
  const prompt = usePromptField({ onChange: (next) => setDraft(key, next), onEnter: () => void submit() })

  return (
    <Arrive fresh plain leave={() => true}>
      <div ref={body} className={PEEK}>
        <PeekHandoff model={model} taskId={taskId} />
        <GateHead steps={steps} className={PEEK_QUESTION} />
        <GateContext text={gate?.context} className={PEEK_CONTEXT} />
        <GateFace steps={steps} />
        {tabId && (
          <pre
            ref={tail}
            className={PEEK_TAIL}
            data-peek-lines={PEEK_LINES}
            onScroll={(e) => {
              const el = e.currentTarget
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_SLACK_PX
            }}
          >
            {lines === null
              ? "…"
              : lines === "unreadable"
                ? t("inbox.outputUnreadable")
                : lines.length === 0
                  ? t("inbox.noOutput")
                  : lines.join("\n")}
          </pre>
        )}
        {mode === "gate" && gate && <GateChoices steps={steps} />}
        {mode === "owed" && gate && <OwedAnswer model={model} gate={gate} />}
        {mode === "menu" && tabId && (
          <div className={PEEK_CHOICES}>
            {MENU_KEYS.map((key) => (
              <Button
                key={key.id}
                busy={busy}
                onClick={() => void run(() => pressKeys(model, taskId, tabId, key.bytes(false)))}
              >
                {key.cap}
              </Button>
            ))}
            <Button onClick={props.onOpenTab}>{t("inbox.openTab")}</Button>
          </div>
        )}
        {(mode === "reply" || mode === "gate") && (
          <form
            className={PEEK_REPLY}
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <textarea
              ref={field}
              rows={1}
              className={PEEK_FIELD}
              value={text}
              disabled={busy}
              placeholder={t("inbox.replyPlaceholder")}
              aria-label={t("inbox.replyPlaceholder")}
              autoComplete="off"
              enterKeyHint="send"
              {...prompt}
            />
            <Button
              variant="icon"
              type="submit"
              busy={busy}
              disabled={text.trim() === ""}
              aria-label={t("inbox.send")}
              title={t("inbox.send")}
            >
              <Icon name="arrow-up" />
            </Button>
          </form>
        )}
      </div>
    </Arrive>
  )
}
