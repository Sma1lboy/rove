import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ParticipantQueueRow, ParticipantSessionState, ParticipantView, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { t, useLocale } from "../../i18n/index.ts"
import { dayClock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { useStore } from "../../store.ts"
import { useFormDraft } from "../../terminal/composer/form-draft.ts"
import type { TranscriptPerspective } from "../../transcript/transcript-via.tsx"
import { TranscriptView } from "../../transcript/transcript-view.tsx"
import {
  GUEST_ASK_CARD,
  GUEST_ASK_FIELD,
  GUEST_ASK_SEND,
  GUEST_DOT,
  GUEST_HEAD,
  GUEST_OWNER_WAIT,
  GUEST_QUEUE_WRAP,
  GUEST_STATE_PILL,
  GUEST_THREAD,
  GUEST_TITLE,
} from "../../ui/pages/guest.ts"
import { GuestNotice } from "../guest-notice.tsx"

const VIEW_POLL_MS = 4_000
const timeOf = dayClock

function newOnce(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isParticipantView(data: unknown): data is ParticipantView {
  if (!data || typeof data !== "object") return false
  const v = data as Record<string, unknown>
  return typeof v.state === "string" && Array.isArray(v.rows)
}

function stateLabel(state: ParticipantSessionState): string {
  switch (state) {
    case "working":
      return t("participant.stateWorking")
    case "waiting-owner":
      return t("participant.stateWaitingOwner")
    case "stopped":
      return t("participant.stateStopped")
    default:
      return t("participant.stateIdle")
  }
}

function stateDot(live: boolean, state: ParticipantSessionState): string {
  if (!live) return "bg-subtle"
  if (state === "waiting-owner") return "bg-warning"
  if (state === "working") return "bg-primary motion-safe:animate-mark-pulse"
  if (state === "stopped") return "bg-subtle"
  return "bg-success"
}

const HELD: ReadonlySet<ParticipantQueueRow["waits"]> = new Set(["retrying", "limit", "held"])

function rowWaitLabel(row: ParticipantQueueRow): string {
  switch (row.waits) {
    case "sending":
      return t("participant.queueSending")
    case "waiting-owner":
      return t("participant.queueWaitingOwner")
    case "draft":
      return t("participant.queueDraft")
    case "unsure":
      return t("participant.queueUnsure")
    case "retrying":
      return t("participant.queueRetrying")
    case "working":
      return t("participant.queueWorking")
    case "limit":
      return t("participant.queueLimit")
    case "held":
      return t("participant.queueHeld")
    default:
      return t("participant.queueQueued")
  }
}

function rowSenderLabel(row: ParticipantQueueRow): string {
  switch (row.from) {
    case "me":
      return t("participant.youRole")
    case "owner":
      return t("participant.ownerRole")
    case "participant":
      return row.name ?? t("participant.roleBadge")
    default:
      return t("participant.roveRole")
  }
}

function ParticipantComposer(props: {
  model: AppModel
  taskId: string
  name: string
  live: boolean
  view: ParticipantView
  onRefresh: () => void
  onEnded: () => void
}) {
  const { model, taskId, name, live, view, onRefresh, onEnded } = props
  const { now, patch, clear } = useFormDraft(`form/participant-say/${taskId}`, { text: "" })
  const { text } = now
  const [busy, setBusy] = useState(false)
  const [taking, setTaking] = useState<{ readonly id: string; readonly restore: boolean } | null>(null)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const onceRef = useRef<string>(newOnce())
  const fieldRef = useRef<HTMLTextAreaElement>(null)

  const handleError = (err: unknown) => {
    if (err instanceof BridgeRequestError) {
      if (err.code === "PARTICIPANT_GONE" || err.code === "TASK_NOT_FOUND") {
        onEnded()
        return
      }
      if (err.code === "PARTICIPANT_BUSY") {
        setNote({ error: true, text: t("participant.queueBusy") })
        return
      }
    }
    setNote({ error: true, text: t("participant.sendFailed", { error: errorText(err) }) })
  }

  const send = () => {
    const body = text.trim()
    if (!body || busy || !live) return
    setBusy(true)
    setNote(null)
    model.client
      .request<{ id: string }>("participant.say", { text: body, once: onceRef.current })
      .then(() => {
        clear()
        onceRef.current = newOnce()
        onRefresh()
      }, handleError)
      .finally(() => setBusy(false))
  }

  const takeBack = async (row: ParticipantQueueRow, restore: boolean) => {
    if (taking?.id === row.id) return
    setTaking({ id: row.id, restore })
    setNote(null)
    try {
      const res = await model.client.request<{ cancelled: boolean; reason?: string }>("participant.takeBack", {
        queueId: row.id,
      })
      if (!res.cancelled) {
        setNote({
          error: true,
          text: t(res.reason === "pasting" ? "participant.queuePasting" : "participant.queueGone"),
        })
      } else if (restore && row.text) {
        const next = text.trim() ? `${row.text}\n${text}` : row.text
        patch({ text: next })
        onceRef.current = newOnce()
        fieldRef.current?.focus({ preventScroll: true })
      }
      onRefresh()
    } catch (err) {
      handleError(err)
    } finally {
      setTaking((now) => (now?.id === row.id ? null : now))
    }
  }

  const rows = view.rows
  const queueItems = useMemo(
    () =>
      rows.map((row) => ({
        id: row.id,
        text: row.from === "rove" ? t("participant.queueSystemNote") : (row.text ?? ""),
      })),
    [rows],
  )
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows])
  const placeholder =
    view.state === "working" || view.state === "waiting-owner"
      ? t("participant.placeholderBusy", { name })
      : t("participant.placeholder", { name })

  return (
    <div className="pb-1">
      {!live && (
        <output className="mb-2 block px-1 text-meta text-warning" data-participant-reconnecting>
          {t("participant.reconnecting")}
        </output>
      )}
      {note && (
        <output className="mb-2 block px-1 text-meta text-muted-foreground">
          {note.error ? <ErrorLine as="span">{note.text}</ErrorLine> : note.text}
        </output>
      )}
      {rows.some((row) => row.from === "me" && row.waits !== "sending" && !row.unsure) && (
        <output className="mb-2 block px-1 text-meta text-muted-foreground" data-participant-held>
          {t("participant.heldNote")}
        </output>
      )}
      {rows.length > 0 && (
        <div className={GUEST_QUEUE_WRAP} data-participant-queue>
          <QueueRows
            items={queueItems}
            name={t("participant.queueHeading")}
            tag={(item) => {
              const row = byId.get(item.id)
              if (!row) return { label: t("participant.queueQueued"), plain: true }
              return {
                label: `${rowSenderLabel(row)} · ${rowWaitLabel(row)}`,
                plain: false,
                warn:
                  row.unsure === true || row.waits === "waiting-owner" || row.waits === "draft" || HELD.has(row.waits),
              }
            }}
            fixed={(item) => {
              const row = byId.get(item.id)
              return !row || row.from !== "me" || row.sending === true
            }}
            busy={(item) => (taking?.id === item.id ? (taking.restore ? "edit" : "remove") : null)}
            canEdit={(item) => {
              const row = byId.get(item.id)
              return row?.from === "me" && row.sending !== true && !row.unsure
            }}
            onEdit={(item) => {
              const row = byId.get(item.id)
              if (row) void takeBack(row, true)
            }}
            onRemove={(item) => {
              const row = byId.get(item.id)
              if (row) void takeBack(row, false)
            }}
            editLabel={t("participant.queueEdit")}
            removeLabel={t("participant.queueRemove")}
          />
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <div className={GUEST_ASK_CARD}>
          <textarea
            ref={fieldRef}
            className={`${GUEST_ASK_FIELD} min-h-12 resize-none text-body`}
            rows={2}
            maxLength={8000}
            placeholder={placeholder}
            aria-label={placeholder}
            value={text}
            onChange={(e) => {
              patch({ text: e.target.value })
              if (note?.error) onceRef.current = newOnce()
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
            }}
            data-participant-input
          />
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-meta text-muted-foreground">
              <Icon name="users-group" size="xs" />
              <span className="truncate">{t("participant.joinedAs", { name })}</span>
            </span>
            <Button
              tone="primary"
              type="submit"
              className={GUEST_ASK_SEND}
              busy={busy}
              disabled={!live || !text.trim()}
              aria-label={t("guest.send")}
              title={t("guest.send")}
              data-participant-send
            >
              <Icon name="arrow-up" size="md" />
            </Button>
          </div>
        </div>
      </form>
    </div>
  )
}

export function ParticipantApp({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  const [seen, setSeen] = useState(conn.hello?.participant ?? null)
  const participant = conn.hello?.participant ?? seen
  if (conn.hello?.participant && conn.hello.participant !== seen) setSeen(conn.hello.participant)
  const [view, setView] = useState<ParticipantView>({ state: "idle", rows: [] })
  const [stopped, setStopped] = useState(false)

  const refreshView = useCallback(() => {
    if (!participant || model.client.conn.get().state !== "open") return
    model.client
      .request<ParticipantView>("participant.view")
      .then((next) => {
        if (isParticipantView(next)) setView(next)
      })
      .catch((err) => {
        if (err instanceof BridgeRequestError && (err.code === "PARTICIPANT_GONE" || err.code === "TASK_NOT_FOUND")) {
          setStopped(true)
        }
      })
  }, [model, participant])

  useEffect(() => model.client.on("guest.ended", () => setStopped(true)), [model])
  useEffect(
    () =>
      model.client.on("participant.update", (data) => {
        if (isParticipantView(data)) setView(data)
      }),
    [model],
  )
  useEffect(() => model.client.onOpen(refreshView), [model, refreshView])
  useEffect(() => {
    if (!participant) return
    refreshView()
    const timer = window.setInterval(refreshView, VIEW_POLL_MS)
    return () => window.clearInterval(timer)
  }, [participant, refreshView])
  useEffect(() => document.documentElement.style.setProperty("--fs-shift", "2px"), [])

  const task = useMemo<TaskRow | null>(
    () =>
      participant && {
        id: participant.taskId,
        title: participant.title,
        label: participant.title,
        branch: "",
        repo: "",
        kind: "task",
        status: "",
        group: "unknown",
        rank: 0,
        activity: null,
        engine: null,
        pr: null,
        report: null,
        deleting: false,
      },
    [participant],
  )
  const hostName = conn.hello?.name
  const perspective = useMemo<TranscriptPerspective | undefined>(
    () => (participant ? { role: "participant", id: participant.id, name: participant.name, hostName } : undefined),
    [participant, hostName],
  )

  const ended = stopped || (conn.state === "retrying" && conn.hello === null && conn.failures >= 2)
  if (ended) return <GuestNotice title={t("participant.ended")} body={t("participant.endedBody")} />
  if (!task || !participant) return <GuestNotice title={t("guest.offline")} />
  const live = conn.state === "open"
  return (
    <div
      className="relative flex h-full min-h-0 flex-col font-sans"
      data-no-wordmark
      data-participant-view={participant.id}
    >
      <header className={GUEST_HEAD}>
        <h1 className={GUEST_TITLE}>{participant.title}</h1>
        <div className="relative mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-4 text-meta text-muted-foreground">
          <span className={`${GUEST_DOT} ${stateDot(live, view.state)}`} aria-hidden="true" />
          <span>{live ? t("guest.viewing", { name: conn.hello?.name ?? "" }) : t("guest.offline")}</span>
          <span className={GUEST_STATE_PILL} data-participant-identity>
            <Icon name="users-group" size="xs" />
            <span>{t("participant.joinedAs", { name: participant.name })}</span>
          </span>
          {live && (
            <span className={GUEST_STATE_PILL} data-participant-state={view.state}>
              {stateLabel(view.state)}
            </span>
          )}
          {live && (
            <span className="text-subtle-foreground">{t("guest.until", { time: timeOf(participant.expiresAt) })}</span>
          )}
        </div>
        {live && view.state === "waiting-owner" && (
          <output className={GUEST_OWNER_WAIT} data-participant-waiting-owner>
            <Icon name="shield-lock" size="sm" className="text-warning" />
            <span>{t("participant.waitingOwnerNotice")}</span>
          </output>
        )}
      </header>
      <div className={GUEST_THREAD}>
        <TranscriptView
          model={model}
          task={task}
          active
          perspective={perspective}
          footer={
            <ParticipantComposer
              model={model}
              taskId={task.id}
              name={participant.name}
              live={live}
              view={view}
              onRefresh={refreshView}
              onEnded={() => setStopped(true)}
            />
          }
        />
      </div>
    </div>
  )
}
