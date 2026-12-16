import type { InboxIcon } from "@sma1lboy/rove-core/connectors/inbox-icons.ts"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import {
  BindDialog,
  type BoundBot,
  type Created,
  EditButton,
  IconChoices,
  SecretDialog,
  botChoices,
  botsSupported,
  canBind,
  channelError,
  channelIcon,
  issueToken,
  seenAs,
  targetText,
} from "../inbox/inbox-channel.tsx"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { dayClock, weekdayDayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import type { RoutinesReply } from "../routines/routines-data.ts"
import { openConnectors, useNarrow } from "../shell/layout.ts"
import { dialog, page, toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { ConfirmInline } from "../ui/confirm-inline.tsx"
import { ConnectorHead } from "../ui/connector-head.tsx"
import { CONNECTOR_ACTIONS } from "../ui/connectors.ts"
import { DialogShell, errorText } from "../ui/dialogs.tsx"
import { ErrorLine } from "../ui/error-line.tsx"
import { Fact } from "../ui/fact.tsx"
import { FIELD, FIELD_LABEL } from "../ui/form.ts"
import { Icon } from "../ui/icon.tsx"
import { DIALOG_BODY } from "../ui/overlay.ts"
import { Select } from "../ui/select.tsx"
import { BENTO, ENG_FACTS, SETTINGS_INPUT, SETTINGS_NOTE, TOKEN_RECENT_ROW, bentoCardClass } from "../ui/settings.ts"
import { CardFold } from "../ui/showcase.tsx"
import { SectionPending, staleClass } from "../ui/stale.tsx"
import { ACTIONS } from "../ui/text.ts"
import { InboxConnectorPhone } from "./settings-inbox-phone.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

interface TokenRow {
  readonly id: string
  readonly name: string
  readonly icon?: string | null
  readonly agent: boolean
  readonly routineId: string | null
  readonly routineName: string | null
  readonly rate: number
  readonly burst: number
  readonly daily?: number
  readonly expiresAt?: string
  readonly createdAt: string
  readonly lastUsedAt: string | null
  readonly last24h: { readonly accepted: number; readonly rejected: number }
  readonly recent: readonly { readonly at: string; readonly accepted: boolean; readonly reason: string }[]
  readonly taskId?: string | null
  readonly bot?: BoundBot | null
  readonly pending?: boolean
  readonly issuedAt?: string | null
}

interface InboxStatus {
  readonly address: { readonly url: string; readonly recipient: string } | null
  readonly tokens: readonly TokenRow[]
}

const RATES = ["1/m", "10/m", "1/s", "2/s", "5/s"] as const
const EXPIRES = ["", "7d", "30d", "90d"] as const

const rateText = (perSecond: number): string =>
  perSecond >= 1
    ? `${perSecond}/s`
    : perSecond * 60 >= 1
      ? `${+(perSecond * 60).toFixed(2)}/m`
      : `${+(perSecond * 3600).toFixed(2)}/h`

const when = weekdayDayClock
const shortWhen = dayClock

const cardIssue = (row: TokenRow | undefined) =>
  row ? { pending: row.pending === true, expect: seenAs(row) } : { pending: true }

const backToSettings = () => () => openConnectors("inbox")

export function NewTokenDialog({ model }: { model: AppModel }) {
  const { client } = model
  const close = backToSettings()
  const [routines, setRoutines] = useState(
    () => lastReply<RoutinesReply>(client, "routine.list")?.automations.filter((a) => !a.script) ?? null,
  )
  const [name, setName] = useState("")
  const [icon, setIcon] = useState<InboxIcon>("inbox")
  const [starts, setStarts] = useState("")
  const [rate, setRate] = useState<string>("2/s")
  const [burst, setBurst] = useState("5")
  const [expires, setExpires] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  const bots = botChoices(model.tasks.get())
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
      const bot = starts.startsWith("bot:") ? starts.slice(4) : null
      if (bot && !(await botsSupported(model))) throw new Error(c("inboxBotUnsupported"))
      const made = await client.request<Created>("inbox.tokenAdd", {
        name: name.trim(),
        ...(icon !== "inbox" ? { icon } : {}),
        ...(bot
          ? { bot, botTask: bots.find((b) => b.id === bot)?.taskId }
          : starts === "agent"
            ? { agent: true }
            : starts
              ? { to: `routine:${starts}` }
              : {}),
        rate,
        burst: Number(burst),
        ...(expires ? { expires } : {}),
      })
      if (bot && made.bot?.id !== bot) throw new Error(c("inboxBotUnsupported"))
      setCreated(made)
    } catch (err) {
      setError(channelError(err))
    } finally {
      setBusy(false)
    }
  }

  if (created) return <SecretDialog created={created} onClose={close} />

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
        <IconChoices value={icon} onPick={setIcon} />
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxPickRoutine")}</span>
          <Select
            label={c("inboxPickRoutine")}
            value={starts}
            picks={[
              { value: "", label: c("inboxDeliverOnly") },
              { value: "agent", label: c("inboxStartsAgent") },
              ...bots.map((bot) => ({ value: `bot:${bot.id}`, label: c("inboxStartsBot", { name: bot.name }) })),
              ...(routines ?? []).map((a) => ({ value: a.id, label: c("inboxStartsRoutine", { name: a.name }) })),
            ]}
            onPick={setStarts}
          />
        </div>
        {starts.startsWith("bot:") && <p className="m-0 text-warning">{c("inboxBindRisk")}</p>}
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
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button type="submit" tone="primary" disabled={busy || !name.trim()}>
            {c("inboxCreate")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

function TokenCard({
  model,
  row,
  shared,
  onOpen,
  onRevoke,
  onBind,
  onIssue,
  onRenamed,
}: {
  model: AppModel
  row: TokenRow
  shared: boolean
  onRenamed: () => void
  onOpen: (taskId: string) => void
  onRevoke: () => Promise<void>
  onBind: () => void
  onIssue: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [reissue, setReissue] = useState(false)
  const chat = row.bot ? (row.bot.taskId ?? null) : (row.taskId ?? null)
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    return work().finally(() => setBusy(false))
  }
  const [busy, setBusy] = useState(false)
  const limits = [
    c("inboxRateValue", { rate: rateText(row.rate), burst: row.burst }),
    row.daily ? c("inboxDaily", { daily: row.daily }) : "",
    row.expiresAt ? c("inboxExpires", { date: when(row.expiresAt) }) : "",
  ].filter(Boolean)
  return (
    <div className={bentoCardClass()}>
      <ConnectorHead
        mark={<Icon name={channelIcon(row)} size="lg" />}
        name={row.name}
        badge={
          <>
            {shared && <span className={`${SETTINGS_NOTE} font-mono`}>{row.id}</span>}
            <EditButton model={model} row={row} onDone={onRenamed} />
          </>
        }
        note={
          targetText(row) ??
          (row.routineId
            ? (row.routineName ?? c("inboxMissingRoutine"))
            : c(row.agent ? "inboxStartsAgent" : "inboxKeeps"))
        }
      >
        {canBind(row) && (
          <Button disabled={busy} onClick={onBind}>
            {c("inboxChange")}
          </Button>
        )}
        <Button disabled={busy} onClick={() => setConfirming(true)}>
          {c("inboxRevoke")}
        </Button>
      </ConnectorHead>
      <dl className={ENG_FACTS}>
        {!row.routineId && (
          <Fact term={c("chatAgent")}>
            {chat ? (
              <Button onClick={() => onOpen(chat)}>{c("chatOpen")}</Button>
            ) : (
              <span className="text-muted-foreground">{c("inboxNoSession")}</span>
            )}
          </Fact>
        )}
        <Fact term={c("inboxToken")}>
          {row.pending && <span className="text-muted-foreground">{c("inboxPending")}</span>}
          <Button disabled={busy} onClick={() => (row.pending ? void run(onIssue) : setReissue(true))}>
            {c(row.pending ? "inboxIssue" : "inboxReissue")}
          </Button>
        </Fact>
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
                    {d.accepted
                      ? c(d.reason === "sent_to_bot" ? "inboxSentToBot" : "inboxAccepted")
                      : c("inboxRefused", { reason: d.reason })}
                  </span>
                </li>
              ))}
            </ul>
          </Fact>
        )}
        <Fact term={c("inboxId")}>
          <code className="min-w-0 select-all break-all text-subtle-foreground">{row.id}</code>
        </Fact>
      </dl>
      {reissue && (
        <ConfirmInline
          body={c("inboxReissueBody")}
          action={c("inboxReissue")}
          busy={busy}
          onCancel={() => setReissue(false)}
          onConfirm={() => void run(onIssue).then(() => setReissue(false))}
        />
      )}
      {confirming && (
        <ConfirmInline
          body={c("inboxRevokeBody", { name: row.name })}
          action={c("inboxRevoke")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setBusy(true)
            void onRevoke().finally(() => setBusy(false))
          }}
        />
      )}
    </div>
  )
}

export function InboxConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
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
        model={model}
        example={example}
        status={status}
        stale={stale}
        failed={failed}
        onRetry={retry}
        busy={busy}
        onNewToken={() => dialog.set(<NewTokenDialog model={model} />)}
        onRotate={() => void act("inbox.rotate").then(() => toast(c("inboxRotated")))}
        onOpenTask={openTask}
        onRevokeToken={(id) => act("inbox.tokenRevoke", { id })}
        onBind={(row) => dialog.set(<BindDialog model={model} row={row} onDone={() => void reload()} />)}
        onRenamed={() => void reload()}
        onIssue={(id) =>
          issueToken(model, id, cardIssue(status?.tokens.find((t) => t.id === id)))
            .catch((err: unknown) => toast(channelError(err), "error"))
            .finally(() => void reload())
        }
      />
    )
  }
  const address = status?.address
  return (
    <section>
      <div className={`${BENTO} ${status ? staleClass(stale) : ""}`} aria-busy={(status && stale) || undefined}>
        <div className={bentoCardClass(true)}>
          <ConnectorHead mark={<Icon name="inbox" size="xl" />} name={c("inboxTitle")} note={c("inboxNote")} />
          {example && <CardFold open={!status?.tokens.length}>{example}</CardFold>}
          <div className={CONNECTOR_ACTIONS}>
            <Button tone="primary" onClick={() => dialog.set(<NewTokenDialog model={model} />)}>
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
            <ConfirmInline
              body={c("inboxRotateBody")}
              action={c("inboxRotate")}
              busy={busy}
              onCancel={() => setConfirmRotate(false)}
              onConfirm={() =>
                void act("inbox.rotate").then(() => {
                  setConfirmRotate(false)
                  toast(c("inboxRotated"))
                })
              }
            />
          )}
        </div>
        {status?.tokens.map((row) => (
          <TokenCard
            key={row.id}
            model={model}
            row={row}
            shared={status.tokens.filter((t) => t.name === row.name).length > 1}
            onRenamed={() => void reload()}
            onOpen={(taskId) => {
              page.set(null)
              model.select(taskId)
            }}
            onRevoke={() => act("inbox.tokenRevoke", { id: row.id })}
            onBind={() => dialog.set(<BindDialog model={model} row={row} onDone={() => void reload()} />)}
            onIssue={() =>
              issueToken(model, row.id, cardIssue(row))
                .catch((err: unknown) => toast(channelError(err), "error"))
                .finally(() => void reload())
            }
          />
        ))}
      </div>
    </section>
  )
}
