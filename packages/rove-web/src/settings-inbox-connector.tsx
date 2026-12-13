import { useEffect, useState } from "react"
import { DialogShell, errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { openConnectors, useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import type { RoutinesReply } from "./routines-data.ts"
import { InboxConnectorPhone } from "./settings-inbox-phone.tsx"
import { SectionPending } from "./settings-rows.tsx"
import { dialog, page, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Fact } from "./ui/fact.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Select } from "./ui/select.tsx"
import {
  BENTO,
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CONFIRM_INLINE,
  ENG_FACTS,
  SETTINGS_ACTIONS,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_INPUT,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  TOKEN_RECENT_ROW,
  bentoCardClass,
} from "./ui/settings.ts"
import { staleClass } from "./ui/stale.tsx"
import { ACTIONS } from "./ui/text.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

interface TokenRow {
  readonly id: string
  readonly name: string
  readonly agent: boolean
  readonly routineId: string | null
  readonly routineName: string | null
  readonly rate: number
  readonly burst: number
  readonly daily?: number
  readonly expiresAt?: string
  readonly lastUsedAt: string | null
  readonly last24h: { readonly accepted: number; readonly rejected: number }
  readonly recent: readonly { readonly at: string; readonly accepted: boolean; readonly reason: string }[]
  readonly taskId?: string | null
}

interface InboxStatus {
  readonly address: { readonly url: string; readonly recipient: string } | null
  readonly tokens: readonly TokenRow[]
}

interface Created {
  readonly id: string
  readonly name: string
  readonly token: string
  readonly url: string
  readonly recipient: string
  readonly command: string
  readonly prompt: string
}

const RATES = ["1/m", "10/m", "1/s", "2/s", "5/s"] as const
const EXPIRES = ["", "7d", "30d", "90d"] as const

const rateText = (perSecond: number): string =>
  perSecond >= 1
    ? `${perSecond}/s`
    : perSecond * 60 >= 1
      ? `${+(perSecond * 60).toFixed(2)}/m`
      : `${+(perSecond * 3600).toFixed(2)}/h`

const when = (iso: string): string => new Date(iso).toLocaleString()
const shortWhen = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

function copy(text: string): void {
  navigator.clipboard.writeText(text).then(
    () => toast(c("inboxCopied")),
    () => {},
  )
}

const backToSettings = () => () => openConnectors("inbox")

function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{label}</span>
      <div className="flex min-w-0 items-start gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-sm bg-inset px-2 py-1 text-meta">{value}</code>
        <Button onClick={() => copy(value)}>{c("inboxCopy")}</Button>
      </div>
    </div>
  )
}

function NewTokenDialog({ model }: { model: AppModel }) {
  const { client } = model
  const close = backToSettings()
  const [routines, setRoutines] = useState(
    () => lastReply<RoutinesReply>(client, "routine.list")?.automations.filter((a) => !a.script) ?? null,
  )
  const [name, setName] = useState("")
  const [id, setId] = useState("")
  const [starts, setStarts] = useState("")
  const [rate, setRate] = useState<string>("2/s")
  const [burst, setBurst] = useState("5")
  const [expires, setExpires] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  useEffect(() => {
    requestRemembered<RoutinesReply>(client, "routine.list").then(
      (reply) => setRoutines(reply.automations.filter((a) => !a.script)),
      () => setRoutines((now) => now ?? []),
    )
  }, [client])

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      setCreated(
        await client.request<Created>("inbox.tokenAdd", {
          name: name.trim(),
          ...(id.trim() ? { id: id.trim() } : {}),
          ...(starts === "agent" ? { agent: true } : starts ? { to: `routine:${starts}` } : {}),
          rate,
          burst: Number(burst),
          ...(expires ? { expires } : {}),
        }),
      )
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <DialogShell title={c("inboxCreatedTitle", { name: created.name })} wide onClose={close}>
        <div className={DIALOG_BODY}>
          <p className="m-0 text-warning">{c("inboxCreated")}</p>
          <Secret label={c("inboxAddress")} value={created.url} />
          <Secret label={c("inboxKey")} value={created.recipient} />
          <Secret label={c("inboxToken")} value={created.token} />
          <Secret label={c("inboxCommand")} value={created.command} />
          <p className={`${SETTINGS_NOTE} m-0`}>{c("inboxCopyPromptNote")}</p>
          <div className={ACTIONS}>
            <Button variant="action" onClick={() => copy(created.prompt)}>
              {c("inboxCopyPrompt")}
            </Button>
            <Button variant="filled" onClick={close}>
              {c("inboxDone")}
            </Button>
          </div>
        </div>
      </DialogShell>
    )
  }

  return (
    <DialogShell title={c("inboxDialogTitle")} onClose={close}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void create()
        }}
      >
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxName")}</span>
          <input
            className={SETTINGS_INPUT}
            // biome-ignore lint/a11y/noAutofocus: the dialog's first field
            autoFocus
            spellCheck={false}
            placeholder="Grok Bot"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxId")}</span>
          <input
            className={`${SETTINGS_INPUT} font-mono`}
            spellCheck={false}
            autoCapitalize="off"
            placeholder={c("inboxIdAuto")}
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
        </label>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxPickRoutine")}</span>
          <Select
            label={c("inboxPickRoutine")}
            value={starts}
            picks={[
              { value: "", label: c("inboxDeliverOnly") },
              { value: "agent", label: c("inboxStartsAgent") },
              ...(routines ?? []).map((a) => ({ value: a.id, label: c("inboxStartsRoutine", { name: a.name }) })),
            ]}
            onPick={setStarts}
          />
        </div>
        <div className="flex flex-wrap gap-4">
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxRate")}</span>
            <Select
              label={c("inboxRate")}
              value={rate}
              picks={RATES.map((r) => ({ value: r, label: r }))}
              onPick={setRate}
            />
          </div>
          <label className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxBurst")}</span>
            <input
              className={`${SETTINGS_INPUT} w-20`}
              inputMode="numeric"
              value={burst}
              onChange={(e) => setBurst(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxExpiry")}</span>
            <Select
              label={c("inboxExpiry")}
              value={expires}
              picks={EXPIRES.map((e) => ({
                value: e,
                label: e ? c("inboxExpiryDays", { days: Number.parseInt(e, 10) }) : c("inboxExpiryNever"),
              }))}
              onPick={setExpires}
            />
          </div>
        </div>
        {error && <p className="m-0 text-error">{error}</p>}
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button type="submit" variant="filled" disabled={busy || !name.trim()}>
            {c("inboxCreate")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

function TokenCard({
  row,
  onOpen,
  onRevoke,
}: {
  row: TokenRow
  onOpen: (taskId: string) => void
  onRevoke: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const limits = [
    c("inboxRateValue", { rate: rateText(row.rate), burst: row.burst }),
    row.daily ? c("inboxDaily", { daily: row.daily }) : "",
    row.expiresAt ? c("inboxExpires", { date: when(row.expiresAt) }) : "",
  ].filter(Boolean)
  return (
    <div className={bentoCardClass()}>
      <div className={CARD_HEAD}>
        <span className={CARD_HEAD_TITLE}>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className={SETTINGS_NAME}>{row.name}</span>
              {row.id !== row.name && <span className={`${SETTINGS_NOTE} font-mono`}>{row.id}</span>}
            </span>
            <span className={SETTINGS_NOTE}>
              {row.routineId
                ? (row.routineName ?? c("inboxMissingRoutine"))
                : c(row.agent ? "inboxStartsAgent" : "inboxKeeps")}
            </span>
          </span>
        </span>
        <Button variant="action" disabled={busy} onClick={() => setConfirming(true)}>
          {c("inboxRevoke")}
        </Button>
      </div>
      <dl className={ENG_FACTS}>
        {!row.routineId && (
          <Fact term={c("chatAgent")}>
            {row.taskId ? (
              <Button onClick={() => onOpen(row.taskId as string)}>{c("chatOpen")}</Button>
            ) : (
              <span className="text-muted">{c("inboxNoSession")}</span>
            )}
          </Fact>
        )}
        <Fact term={c("inboxRate")}>{limits.join(" · ")}</Fact>
        <Fact term={c("inboxLastUsed")}>
          {row.lastUsedAt ? <time title={when(row.lastUsedAt)}>{shortWhen(row.lastUsedAt)}</time> : c("inboxNever")}
        </Fact>
        <Fact term={c("inboxDay")}>{c("inboxDayValue", row.last24h)}</Fact>
        {row.recent.length > 0 && (
          <Fact term={c("inboxRecent")}>
            <ul className="m-0 flex w-full list-none flex-col gap-0.5 p-0">
              {row.recent.slice(0, 5).map((d) => (
                <li key={d.at} className={TOKEN_RECENT_ROW}>
                  <time className="text-subtle" title={when(d.at)}>
                    {shortWhen(d.at)}
                  </time>
                  <span className={d.accepted ? "text-diff-added" : "text-diff-removed"}>
                    {d.accepted ? c("inboxAccepted") : c("inboxRefused", { reason: d.reason })}
                  </span>
                </li>
              ))}
            </ul>
          </Fact>
        )}
      </dl>
      {confirming && (
        <div className={CONFIRM_INLINE}>
          <p>{c("inboxRevokeBody", { name: row.name })}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button onClick={() => setConfirming(false)}>{t("dialog.cancel")}</Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void onRevoke().finally(() => setBusy(false))
              }}
            >
              {c("inboxRevoke")}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function InboxConnector({ model }: { model: AppModel }) {
  const narrow = useNarrow()
  const { client } = model
  const [status, setStatus] = useState(() => lastReply<InboxStatus>(client, "inbox.status") ?? null)
  const [stale, setStale] = useState(() => lastReply(client, "inbox.status") !== undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const [busy, setBusy] = useState(false)
  const reload = () =>
    requestRemembered<InboxStatus>(client, "inbox.status").then(
      (next) => {
        setStatus(next)
        setStale(false)
      },
      (err: unknown) => {
        setStale(false)
        setFailed(errorText(err))
      },
    )
  const retry = () => {
    setFailed(null)
    void reload()
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per client
  useEffect(() => {
    void reload()
  }, [client])
  const act = async (op: string, args: Record<string, unknown> = {}) => {
    setBusy(true)
    try {
      await client.request(op, args)
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setBusy(false)
      await reload()
    }
  }
  const openTask = (taskId: string) => {
    page.set(null)
    model.select(taskId)
  }
  if (narrow) {
    return (
      <InboxConnectorPhone
        status={status}
        stale={stale}
        failed={failed}
        onRetry={retry}
        busy={busy}
        onNewToken={() => dialog.set(<NewTokenDialog model={model} />)}
        onRotate={() => void act("inbox.rotate").then(() => toast(c("inboxRotated")))}
        onOpenTask={openTask}
        onRevokeToken={(id) => act("inbox.tokenRevoke", { id })}
      />
    )
  }
  const address = status?.address
  return (
    <section className="flex flex-col pt-4">
      <h2 className={SETTINGS_GROUP_LABEL}>{c("inbox")}</h2>
      <p className={SETTINGS_GROUP_HINT}>{c("inboxHint")}</p>
      <div className={`${BENTO} ${status ? staleClass(stale) : ""}`} aria-busy={(status && stale) || undefined}>
        <div className={bentoCardClass(true)}>
          <div className={CARD_HEAD}>
            <span className={CARD_HEAD_TITLE}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={SETTINGS_NAME}>{c("inboxTitle")}</span>
                <span className={SETTINGS_NOTE}>{c("inboxNote")}</span>
              </span>
            </span>
            <Button variant="filled" onClick={() => dialog.set(<NewTokenDialog model={model} />)}>
              {c("inboxNew")}
            </Button>
          </div>
          {address ? (
            <dl className={ENG_FACTS}>
              <Fact term={c("inboxAddress")}>
                <code className="min-w-0 select-all break-all">{address.url}</code>
              </Fact>
              <Fact term={c("inboxKey")}>
                <code className="min-w-0 select-all break-all">{address.recipient}</code>
                <Button disabled={busy} onClick={() => setConfirmRotate(true)}>
                  {c("inboxRotate")}
                </Button>
              </Fact>
            </dl>
          ) : status ? (
            <p className={`${SETTINGS_NOTE} m-0`}>{c("inboxNone")}</p>
          ) : (
            <SectionPending failed={failed !== null} error={failed ?? ""} rows={2} onRetry={retry} />
          )}
          {confirmRotate && (
            <div className={CONFIRM_INLINE}>
              <p>{c("inboxRotateBody")}</p>
              <div className={SETTINGS_ACTIONS}>
                <Button onClick={() => setConfirmRotate(false)}>{t("dialog.cancel")}</Button>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() =>
                    void act("inbox.rotate").then(() => {
                      setConfirmRotate(false)
                      toast(c("inboxRotated"))
                    })
                  }
                >
                  {c("inboxRotate")}
                </Button>
              </div>
            </div>
          )}
        </div>
        {status?.tokens.map((row) => (
          <TokenCard
            key={row.id}
            row={row}
            onOpen={(taskId) => {
              page.set(null)
              model.select(taskId)
            }}
            onRevoke={() => act("inbox.tokenRevoke", { id: row.id })}
          />
        ))}
      </div>
    </section>
  )
}
