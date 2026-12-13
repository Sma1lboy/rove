import { useState } from "react"
import { t } from "./i18n/index.ts"
import { SectionPending } from "./settings-rows.tsx"
import {
  PhoneConfirmSheet,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorLink,
  PhoneConnectorRow,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "./ui/connectors-phone.tsx"
import { PhoneFact, PhoneGroup } from "./ui/phone.tsx"
import { TOKEN_RECENT_ROW } from "./ui/settings.ts"
import { staleClass } from "./ui/stale.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

export interface InboxPhoneToken {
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

const when = (iso: string): string => new Date(iso).toLocaleString()
const shortWhen = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

function PhoneTokenCard({
  row,
  onOpen,
  onRevoke,
}: {
  row: InboxPhoneToken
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
  const subtitle = row.routineId
    ? (row.routineName ?? c("inboxMissingRoutine"))
    : c(row.agent ? "inboxStartsAgent" : "inboxKeeps")
  return (
    <>
      <PhoneGroup>
        <PhoneConnectorHeader title={row.name} badge={row.id !== row.name ? row.id : undefined} note={subtitle} />
        {!row.routineId &&
          (row.taskId ? (
            <PhoneConnectorRow
              label={c("chatAgent")}
              value={c("chatOpen")}
              accent
              chevron
              onClick={() => onOpen(row.taskId as string)}
            />
          ) : (
            <PhoneFact label={c("chatAgent")}>
              <span className="text-muted">{c("inboxNoSession")}</span>
            </PhoneFact>
          ))}
        <PhoneFact label={c("inboxRate")}>{limits.join(" · ")}</PhoneFact>
        <PhoneFact label={c("inboxLastUsed")}>
          {row.lastUsedAt ? <time title={when(row.lastUsedAt)}>{shortWhen(row.lastUsedAt)}</time> : c("inboxNever")}
        </PhoneFact>
        <PhoneFact label={c("inboxDay")}>{c("inboxDayValue", row.last24h)}</PhoneFact>
        {row.recent.length > 0 && (
          <PhoneConnectorStackRow label={c("inboxRecent")}>
            <ul className="m-0 flex w-full list-none flex-col gap-1 p-0 text-meta">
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
          </PhoneConnectorStackRow>
        )}
        <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
          {c("inboxRevoke")}
        </PhoneConnectorActionRow>
      </PhoneGroup>
      {confirming && (
        <PhoneConfirmSheet
          title={row.name}
          body={c("inboxRevokeBody", { name: row.name })}
          confirmLabel={c("inboxRevoke")}
          cancelLabel={t("dialog.cancel")}
          busy={busy}
          onConfirm={() => {
            setBusy(true)
            void onRevoke().finally(() => {
              setBusy(false)
              setConfirming(false)
            })
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  )
}

export function InboxConnectorPhone(props: {
  status: InboxPhoneStatus | null
  stale: boolean
  failed: string | null
  onRetry: () => void
  busy: boolean
  onNewToken: () => void
  onRotate: () => void
  onOpenTask: (taskId: string) => void
  onRevokeToken: (id: string) => Promise<void>
}) {
  const [confirmRotate, setConfirmRotate] = useState(false)
  const address = props.status?.address
  return (
    <>
      <PhoneConnectorSection label={c("inbox")} hint={c("inboxHint")}>
        <div
          className={`flex flex-col gap-3 ${props.status ? staleClass(props.stale) : ""}`}
          aria-busy={(props.status && props.stale) || undefined}
        >
          <PhoneGroup>
            <PhoneConnectorHeader title={c("inboxTitle")} note={c("inboxNote")} />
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
              <div className="px-3 py-2.5">
                <p className="m-0 font-sans text-meta text-muted">{c("inboxNone")}</p>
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
              row={row}
              onOpen={props.onOpenTask}
              onRevoke={() => props.onRevokeToken(row.id)}
            />
          ))}
        </div>
      </PhoneConnectorSection>
      {confirmRotate && (
        <PhoneConfirmSheet
          title={c("inboxRotate")}
          body={c("inboxRotateBody")}
          confirmLabel={c("inboxRotate")}
          cancelLabel={t("dialog.cancel")}
          busy={props.busy}
          onConfirm={() => {
            props.onRotate()
            setConfirmRotate(false)
          }}
          onClose={() => setConfirmRotate(false)}
        />
      )}
    </>
  )
}
