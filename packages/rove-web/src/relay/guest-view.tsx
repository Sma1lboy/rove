import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import type { TranscriptPerspective } from "../transcript/transcript-via.tsx"
import { TranscriptView } from "../transcript/transcript-view.tsx"

import { GUEST_ASK_CARD, GUEST_ASK_FIELD, GUEST_ASK_SEND, GUEST_DOT, GUEST_THREAD } from "../ui/pages/guest.ts"
import { GUEST_NAME_KEY } from "./guest-notice.tsx"
import { SharedCard, SharedNotice, useSharedLook } from "./shared-card.tsx"

const timeOf = dayClock

function AskBox({ model, taskId }: { model: AppModel; taskId: string }) {
  const [name, setName] = useState(() => localStorage.getItem(GUEST_NAME_KEY) ?? "")
  const { now, patch, clear } = useFormDraft(`form/guest-ask/${taskId}`, { text: "" })
  const { text } = now
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const send = () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    localStorage.setItem(GUEST_NAME_KEY, name.trim())
    model.client
      .request("guest.ask", { text: body, name: name.trim() })
      .then(
        () => {
          clear()
          setNote({ text: t("guest.sent") })
        },
        (err) =>
          setNote({
            error: true,
            text:
              err instanceof BridgeRequestError && err.code === "GUEST_BUSY"
                ? t("guest.busy")
                : t("guest.sendFailed", { error: errorText(err) }),
          }),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {note && (
        <output className="mb-2 px-1 text-meta text-muted-foreground">
          {note.error ? <ErrorLine as="span">{note.text}</ErrorLine> : note.text}
        </output>
      )}
      <div className={GUEST_ASK_CARD} data-keep-clear="">
        <textarea
          className={`${GUEST_ASK_FIELD} min-h-12 resize-none text-body`}
          rows={2}
          maxLength={400}
          placeholder={t("guest.askPlaceholder")}
          aria-label={t("guest.askPlaceholder")}
          value={text}
          onChange={(e) => patch({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="flex min-w-0 items-center gap-2">
          <input
            className={`${GUEST_ASK_FIELD} min-w-0 flex-1 text-meta`}
            maxLength={40}
            placeholder={t("guest.namePlaceholder")}
            aria-label={t("guest.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            tone="primary"
            type="submit"
            className={GUEST_ASK_SEND}
            busy={busy}
            disabled={!text.trim()}
            aria-label={t("guest.send")}
            title={t("guest.send")}
          >
            <Icon name="arrow-up" size="md" />
          </Button>
        </div>
      </div>
    </form>
  )
}

export function GuestApp({ model }: { model: AppModel }) {
  useLocale()
  const conn = useStore(model.client.conn)
  const [seen, setSeen] = useState(conn.hello?.guest ?? null)
  const guest = conn.hello?.guest ?? seen
  if (conn.hello?.guest && conn.hello.guest !== seen) setSeen(conn.hello.guest)
  const task = useMemo<TaskRow | null>(
    () =>
      guest && {
        id: guest.taskId,
        title: guest.title,
        label: guest.title,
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
    [guest],
  )
  const [stopped, setStopped] = useState(false)
  const hostName = conn.hello?.name
  const perspective = useMemo<TranscriptPerspective>(() => ({ role: "guest", hostName }), [hostName])
  useEffect(() => model.client.on("guest.ended", () => setStopped(true)), [model])
  useSharedLook()
  const ended = stopped || (conn.state === "retrying" && conn.hello === null && conn.failures >= 2)
  if (ended) return <SharedNotice title={guest?.title} heading={t("guest.ended")} body={t("guest.endedBody")} />
  if (!task || !guest) return <SharedNotice heading={conn.failures === 0 ? <Dots /> : t("guest.offline")} />
  const live = conn.state === "open"
  return (
    <SharedCard
      title={guest.title}
      meta={
        <>
          <span className="inline-flex min-w-0 items-center gap-2">
            <span className={`${GUEST_DOT} ${live ? "bg-success" : "bg-subtle"}`} aria-hidden="true" />
            <span className="truncate">
              {live ? t("guest.viewing", { name: conn.hello?.name ?? "" }) : t("guest.offline")}
            </span>
          </span>
          {live && (
            <span className="text-subtle-foreground">{t("guest.until", { time: timeOf(guest.expiresAt) })}</span>
          )}
        </>
      }
    >
      <div className={GUEST_THREAD}>
        <TranscriptView
          model={model}
          task={task}
          active
          perspective={perspective}
          footer={<AskBox model={model} taskId={task.id} />}
        />
      </div>
    </SharedCard>
  )
}
