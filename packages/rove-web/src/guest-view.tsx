import { IconArrowUp } from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "./bridge.ts"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { TranscriptView } from "./transcript-view.tsx"
import { Button } from "./ui/button.tsx"
import { errorText } from "./ui/dialogs.tsx"
import { GUEST_ASK_CARD, GUEST_ASK_FIELD, GUEST_DOT, GUEST_HEAD, GUEST_THREAD, GUEST_TITLE } from "./ui/guest.ts"
import { BRACKET, CONNECT, CONNECT_CARD, WORDMARK } from "./ui/shell.ts"
import { KICKER } from "./ui/text.ts"
import { CHAT_FLOAT } from "./ui/transcript.ts"

export const GUEST_TOKEN_PREFIX = "guest-"
const NAME_KEY = "rove.guest.name"

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })

function Notice({ title, body }: { title: string; body?: string }) {
  return (
    <div className={CONNECT}>
      <div className={CONNECT_CARD}>
        <span className={WORDMARK}>
          <span className={BRACKET}>[</span> rove <span className={BRACKET}>]</span>
        </span>
        <h1 className={`${KICKER} text-muted-foreground`}>{title}</h1>
        {body && <p className="text-muted-foreground">{body}</p>}
      </div>
    </div>
  )
}

function AskBox({ model }: { model: AppModel }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "")
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const send = () => {
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    localStorage.setItem(NAME_KEY, name.trim())
    model.client
      .request("guest.ask", { text: body, name: name.trim() })
      .then(
        () => {
          setText("")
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
      className={`${CHAT_FLOAT} pb-3`}
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {note && (
        <output className={`mb-2 px-1 text-meta ${note.error ? "text-error" : "text-muted-foreground"}`}>
          {note.text}
        </output>
      )}
      <div className={GUEST_ASK_CARD}>
        <textarea
          className={`${GUEST_ASK_FIELD} min-h-12 resize-none text-body`}
          rows={2}
          maxLength={400}
          placeholder={t("guest.askPlaceholder")}
          aria-label={t("guest.askPlaceholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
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
            className="grid size-8 min-h-0 flex-none place-items-center rounded-full! border-0 p-0!"
            disabled={busy || !text.trim()}
            aria-label={t("guest.send")}
            title={t("guest.send")}
          >
            <IconArrowUp aria-hidden="true" size={18} />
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
  useEffect(() => model.client.on("guest.ended", () => setStopped(true)), [model])
  useEffect(() => document.documentElement.style.setProperty("--fs-shift", "2px"), [])
  const ended = stopped || (conn.state === "retrying" && conn.hello === null && conn.failures >= 2)
  if (ended) return <Notice title={t("guest.ended")} body={t("guest.endedBody")} />
  if (!task || !guest) return <Notice title={t("guest.offline")} />
  const live = conn.state === "open"
  return (
    <div className="relative flex h-full min-h-0 flex-col font-sans">
      <header className={GUEST_HEAD}>
        <h1 className={GUEST_TITLE}>{guest.title}</h1>
        <p className="relative mt-2.5 mb-0 flex flex-wrap gap-x-3 pl-3.5 text-meta text-muted-foreground">
          <span className={`${GUEST_DOT} ${live ? "bg-success" : "bg-subtle"}`} aria-hidden="true" />
          <span>{live ? t("guest.viewing", { name: conn.hello?.name ?? "" }) : t("guest.offline")}</span>
          {live && <span className="text-subtle">{t("guest.until", { time: timeOf(guest.expiresAt) })}</span>}
        </p>
      </header>
      <div className={GUEST_THREAD}>
        <TranscriptView model={model} task={task} active footer={<span />} />
      </div>
      <AskBox model={model} />
    </div>
  )
}
