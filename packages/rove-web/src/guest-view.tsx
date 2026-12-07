import { useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { TranscriptView } from "./transcript-view.tsx"
import { Button } from "./ui/button.tsx"
import { BRACKET, CHAT_MAIN, CONNECT, CONNECT_CARD, WORDMARK } from "./ui/shell.ts"
import { INPUT, KICKER } from "./ui/text.ts"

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
        <h1 className={`${KICKER} text-muted`}>{title}</h1>
        {body && <p className="text-muted">{body}</p>}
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
      className="flex flex-none flex-col gap-2 border-t-hairline border-t-line p-3"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {note && <output className={note.error ? "text-meta text-error" : "text-meta text-muted"}>{note.text}</output>}
      <textarea
        className={`${INPUT} min-h-16 resize-none`}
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
          className={`${INPUT} min-w-0 flex-1`}
          maxLength={40}
          placeholder={t("guest.namePlaceholder")}
          aria-label={t("guest.namePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button variant="filled" type="submit" className="flex-none" disabled={busy || !text.trim()}>
          {t("guest.send")}
        </Button>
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
  const ended = stopped || (conn.state === "retrying" && conn.hello === null && conn.failures >= 2)
  if (ended) return <Notice title={t("guest.ended")} body={t("guest.endedBody")} />
  if (!task || !guest) return <Notice title={t("guest.offline")} />
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-none flex-wrap items-baseline gap-x-3 border-b-hairline border-b-line px-3 py-2">
        <h1 className="m-0 min-w-0 flex-1 basis-40 truncate text-body font-medium">{guest.title}</h1>
        <span className="text-meta text-muted">
          {conn.state === "open"
            ? `${t("guest.viewing", { name: conn.hello?.name ?? "" })} · ${t("guest.until", { time: timeOf(guest.expiresAt) })}`
            : t("guest.offline")}
        </span>
      </header>
      <div className={CHAT_MAIN}>
        <TranscriptView model={model} task={task} active />
      </div>
      <AskBox model={model} />
    </div>
  )
}
