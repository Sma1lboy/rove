import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneFact, PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useState } from "react"
import { t } from "../i18n/index.ts"
import { ChannelMark } from "../inbox/channel-mark.tsx"
import { type BoundBot, EditButton, canBind, targetText } from "../inbox/inbox-channel.tsx"
import { WebhookControls, type WebhookView, recentText } from "../inbox/inbox-webhook.tsx"
import { dayClock, needsYear, weekdayDayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorLink,
  PhoneConnectorRow,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "../ui/pages/connectors-phone.tsx"
import { TOKEN_RECENT_ROW } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

export interface InboxPhoneToken {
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

export interface InboxPhoneStatus {
  readonly address: { readonly url: string; readonly recipient: string } | null
  readonly tokens: readonly InboxPhoneToken[]
}

const rateText = (perSecond: number): string =>
  perSecond >= 1
    ? `${perSecond}/s`
    : perSecond * 60 >= 1
      ? `${+(perSecond * 60).toFixed(2)}/m`
      : `${+(perSecond * 3600).toFixed(2)}/h`

const when = (at: string): string => weekdayDayClock(at, undefined, needsYear(at))

function PhoneTokenCard({
  model,
  row,
  shared,
  onRenamed,
  onOpen,
  onRevoke,
  onBind,
  onIssue,
}: {
  model: AppModel
  row: InboxPhoneToken
  shared: boolean
  onRenamed: () => void
  onOpen: (taskId: string) => void
  onRevoke: () => Promise<void>
  onBind: () => void
  onIssue: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [reissue, setReissue] = useState(false)
  const [busy, setBusy] = useState(false)
  const chat = row.bot ? (row.bot.taskId ?? null) : (row.taskId ?? null)
  const issue = () => {
    setBusy(true)
    void onIssue().finally(() => {
      setBusy(false)
      setReissue(false)
    })
  }
  const limits = [
    c("inboxRateValue", { rate: rateText(row.rate), burst: row.burst }),
    row.daily ? c("inboxDaily", { daily: row.daily }) : "",
    row.expiresAt ? c("inboxExpires", { date: when(row.expiresAt) }) : "",
  ].filter(Boolean)
  const subtitle =
    targetText(row) ??
    (row.routineId ? (row.routineName ?? c("inboxMissingRoutine")) : c(row.agent ? "inboxStartsAgent" : "inboxKeeps"))
  return (
    <>
      <PhoneGroup>
        <PhoneConnectorHeader
          icon={<ChannelMark model={model} icon={row.icon} size="lg" />}
          title={
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate">{row.name}</span>
              <EditButton model={model} row={row} onDone={onRenamed} />
            </span>
          }
          badge={shared ? <span className="font-mono">{row.id}</span> : undefined}
          note={subtitle}
        />
        {canBind(row) && (
          <PhoneConnectorRow label={c("inboxGoesTo")} value={c("inboxChange")} accent chevron onClick={onBind} />
        )}
        {!row.routineId &&
          (chat ? (
            <PhoneConnectorRow
              label={c("chatAgent")}
              value={c("chatOpen")}
              accent
              chevron
              onClick={() => onOpen(chat)}
            />
          ) : (
            <PhoneFact label={c("chatAgent")}>
              <span className="text-muted-foreground">{c("inboxNoSession")}</span>
            </PhoneFact>
          ))}
        <PhoneConnectorStackRow label={c("hookTitle")}>
          <span className="flex flex-wrap items-center gap-2 text-meta">
            <WebhookControls model={model} row={row} onDone={onRenamed} />
          </span>
        </PhoneConnectorStackRow>
        <PhoneFact label={c("inboxRate")}>{limits.join(" · ")}</PhoneFact>
        <PhoneFact label={c("inboxLastUsed")}>
          {row.lastUsedAt ? (
            <time title={when(row.lastUsedAt)}>{dayClock(row.lastUsedAt, needsYear(row.lastUsedAt))}</time>
          ) : (
            c("inboxNever")
          )}
        </PhoneFact>
        <PhoneFact label={c("inboxDay")}>{c("inboxDayValue", row.last24h)}</PhoneFact>
        {row.recent.length > 0 && (
          <PhoneConnectorStackRow label={c("inboxRecent")}>
            <ul className="m-0 flex w-full list-none flex-col gap-1 p-0 text-meta">
              {row.recent.slice(0, 5).map((d) => (
                <li key={d.at} className={TOKEN_RECENT_ROW}>
                  <time className="text-subtle" title={when(d.at)}>
                    {dayClock(d.at, needsYear(d.at))}
                  </time>
                  <span className={d.accepted ? "text-diff-added" : "text-diff-removed"}>{recentText(d)}</span>
                </li>
              ))}
            </ul>
          </PhoneConnectorStackRow>
        )}
        <PhoneFact label={c("inboxId")}>
          <code className="min-w-0 select-all break-all text-subtle-foreground">{row.id}</code>
        </PhoneFact>
        {(row.pending || row.noToken) && <PhoneFact label={c("inboxToken")}>{c("inboxPending")}</PhoneFact>}
        <PhoneConnectorActionRow
          tone="accent"
          disabled={busy}
          onClick={() => (row.pending || row.noToken ? issue() : setReissue(true))}
        >
          {c(row.pending || row.noToken ? "inboxIssue" : "inboxReissue")}
        </PhoneConnectorActionRow>
        <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
          {c("inboxRevoke")}
        </PhoneConnectorActionRow>
      </PhoneGroup>
      {reissue && (
        <ConfirmInline
          title={row.name}
          body={c("inboxReissueBody")}
          action={c("inboxReissue")}
          busy={busy}
          onConfirm={issue}
          onCancel={() => setReissue(false)}
        />
      )}
      {confirming && (
        <ConfirmInline
          title={row.name}
          body={c("inboxRevokeBody", { name: row.name })}
          action={c("inboxRevoke")}
          busy={busy}
          onConfirm={() => {
            setBusy(true)
            void onRevoke().finally(() => {
              setBusy(false)
              setConfirming(false)
            })
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}

export function InboxConnectorPhone(props: {
  model: AppModel
  onRenamed: () => void
  example?: ReactNode
  status: InboxPhoneStatus | null
  stale: boolean
  failed: string | null
  onRetry: () => void
  busy: boolean
  onNewToken: () => void
  onRotate: () => void
  onOpenTask: (taskId: string) => void
  onRevokeToken: (id: string) => Promise<void>
  onBind: (row: InboxPhoneToken) => void
  onIssue: (id: string) => Promise<void>
}) {
  const [confirmRotate, setConfirmRotate] = useState(false)
  const address = props.status?.address
  return (
    <>
      <PhoneConnectorSection>
        <div
          className={`flex flex-col gap-3 ${props.status ? staleClass(props.stale) : ""}`}
          aria-busy={(props.status && props.stale) || undefined}
        >
          <PhoneGroup>
            <PhoneConnectorHeader
              icon={<Icon name="inbox" size="xl" />}
              title={c("inboxTitle")}
              note={c("inboxNote")}
            />
            {props.example && (
              <CardFold open={!props.status?.tokens.length} row>
                {props.example}
              </CardFold>
            )}
            {address ? (
              <>
                <PhoneConnectorStackRow label={c("inboxAddress")}>
                  <code className="select-all break-all font-mono text-meta">{address.url}</code>
                </PhoneConnectorStackRow>
                <PhoneConnectorStackRow
                  label={c("inboxKey")}
                  trailing={
                    <PhoneConnectorLink tone="danger" disabled={props.busy} onClick={() => setConfirmRotate(true)}>
                      {c("inboxRotate")}
                    </PhoneConnectorLink>
                  }
                >
                  <code className="select-all break-all font-mono text-meta">{address.recipient}</code>
                </PhoneConnectorStackRow>
              </>
            ) : props.status ? (
              <div className="px-3 py-2">
                <p className="m-0 font-sans text-meta text-muted-foreground">{c("inboxNone")}</p>
              </div>
            ) : (
              <SectionPending
                failed={props.failed !== null}
                error={props.failed ?? ""}
                rows={2}
                className="px-3"
                onRetry={props.onRetry}
              />
            )}
            <PhoneConnectorActionRow tone="accent" onClick={props.onNewToken}>
              {c("inboxNew")}
            </PhoneConnectorActionRow>
          </PhoneGroup>
          {props.status?.tokens.map((row) => (
            <PhoneTokenCard
              key={row.id}
              model={props.model}
              row={row}
              shared={props.status?.tokens.filter((t) => t.name === row.name).length !== 1}
              onRenamed={props.onRenamed}
              onOpen={props.onOpenTask}
              onRevoke={() => props.onRevokeToken(row.id)}
              onBind={() => props.onBind(row)}
              onIssue={() => props.onIssue(row.id)}
            />
          ))}
        </div>
      </PhoneConnectorSection>
      {confirmRotate && (
        <ConfirmInline
          title={c("inboxRotate")}
          body={c("inboxRotateBody")}
          action={c("inboxRotate")}
          busy={props.busy}
          onConfirm={() => {
            props.onRotate()
            setConfirmRotate(false)
          }}
          onCancel={() => setConfirmRotate(false)}
        />
      )}
    </>
  )
}
