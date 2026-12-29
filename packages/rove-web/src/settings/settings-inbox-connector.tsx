import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { FACTS, Fact } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { isTasksPatch } from "rove-bridge/tasks-patch"
import { t } from "../i18n/index.ts"
import { ChannelMark } from "../inbox/channel-mark.tsx"
import {
  BindDialog,
  type BoundBot,
  EditButton,
  canBind,
  channelError,
  issueToken,
  seenAs,
  targetText,
} from "../inbox/inbox-channel.tsx"
import { NewTokenDialog } from "../inbox/inbox-new-channel.tsx"
import { WebhookControls, type WebhookView, recentText } from "../inbox/inbox-webhook.tsx"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { dayClock, weekdayDayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { dialog, page, toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { CONNECTOR_ACTIONS } from "../ui/pages/connectors.ts"
import { BENTO, TOKEN_RECENT_ROW, bentoCardClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"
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
  readonly noToken?: boolean
  readonly issuedAt?: string | null
  readonly webhook?: WebhookView | null
}

interface InboxStatus {
  readonly address: { readonly url: string; readonly recipient: string } | null
  readonly tokens: readonly TokenRow[]
}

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
      <CardHead
        mark={<ChannelMark model={model} icon={row.icon} size="lg" />}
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
        <MoreButton
          label={c("moreFor", { name: row.name })}
          disabled={busy}
          items={[
            ...(canBind(row) ? [{ label: c("inboxChange"), run: onBind }] : []),
            { label: c("inboxRevoke"), danger: true, run: () => setConfirming(true) },
          ]}
        />
      </CardHead>
      <dl className={FACTS}>
        {!row.routineId && (
          <Fact term={c("chatAgent")}>
            {chat ? (
              <Button variant="link" onClick={() => onOpen(chat)}>
                {c("chatOpen")}
              </Button>
            ) : (
              <span className="text-muted-foreground">{c("inboxNoSession")}</span>
            )}
          </Fact>
        )}
        <Fact term={c("inboxToken")}>
          {(row.pending || row.noToken) && <span className="text-muted-foreground">{c("inboxPending")}</span>}
          <Button
            variant="link"
            busy={busy}
            onClick={() => (row.pending || row.noToken ? void run(onIssue) : setReissue(true))}
          >
            {c(row.pending || row.noToken ? "inboxIssue" : "inboxReissue")}
          </Button>
        </Fact>
        <Fact term={c("hookTitle")}>
          <WebhookControls model={model} row={row} onDone={onRenamed} />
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
                  <span className={d.accepted ? "text-diff-added" : "text-diff-removed"}>{recentText(d)}</span>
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
  const channels = useStore(model.inboxChannels)
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when a channel changes or an inbox delivery arrives
  useEffect(() => {
    void reload()
    const offPatch = client.on("tasks.patch", (data) => {
      if (isTasksPatch(data) && data.inboxStamp !== undefined) void reload()
    })
    return offPatch
  }, [client, channels])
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
        /* act-ok: 3 rotate confirm has busy */
        onRotate={() => void act("inbox.rotate").then(() => toast(c("inboxRotated")))}
        onOpenTask={openTask}
        /* act-ok: 3 revoke confirm has busy */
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
          <CardHead mark={<Icon name="inbox" size="xl" />} name={c("inboxTitle")} note={c("inboxNote")} />
          {example && <CardFold open={!status?.tokens.length}>{example}</CardFold>}
          <div className={CONNECTOR_ACTIONS}>
            <Button tone="primary" onClick={() => dialog.set(<NewTokenDialog model={model} />)}>
              {c("inboxNew")}
            </Button>
          </div>
          {address ? (
            <dl className={FACTS}>
              <Fact term={c("inboxAddress")}>
                <code className="min-w-0 select-all break-all">{address.url}</code>
              </Fact>
              <Fact term={c("inboxKey")}>
                <code className="min-w-0 select-all break-all">{address.recipient}</code>
                <Button variant="link" disabled={busy} onClick={() => setConfirmRotate(true)}>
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
                /* act-ok: 3 rotate confirm has busy */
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
            /* act-ok: 3 revoke confirm has busy */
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
