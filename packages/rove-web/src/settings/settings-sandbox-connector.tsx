import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { CONFIRM_INLINE } from "@sma1lboy/rove-ui/confirm-inline.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { connectorsChanged } from "../connectors/connectors-status.ts"
import { t } from "../i18n/index.ts"
import { lastReply, remember, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { MoreButton } from "../ui/controls/more-button.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PhoneConnectorActionRow, PhoneConnectorHeader } from "../ui/pages/connectors-phone.tsx"
import { SETTINGS_ACTIONS, bentoCardClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

export type SandboxProviderId = "e2b" | "daytona"
export type SandboxSize = "small" | "medium" | "large"

export interface SandboxStatus {
  readonly key: "env" | "saved" | "dotenv" | null
  readonly github: boolean | null
  readonly size?: SandboxSize
}

const c = (key: string): string => t(`settings.connectors.${key}`)
const SIZES: readonly SandboxSize[] = ["small", "medium", "large"]
const KEY_URL: Readonly<Record<SandboxProviderId, string>> = {
  e2b: "https://e2b.dev/dashboard?tab=keys",
  daytona: "https://app.daytona.io/dashboard/keys",
}
const LINK_LABEL: Readonly<Record<SandboxProviderId, string>> = {
  e2b: "e2b.dev",
  daytona: "app.daytona.io",
}

export function SandboxConnector({
  model,
  example,
  provider,
}: {
  model: AppModel
  example?: ReactNode
  provider: SandboxProviderId
}) {
  const narrow = useNarrow()
  const statusOp = `${provider}.status`
  const [status, setStatus] = useState<SandboxStatus | null>(() => lastReply<SandboxStatus>(model, statusOp) ?? null)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [stale, setStale] = useState(() => lastReply(model, statusOp) !== undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => {
    setFailed(null)
    setAttempt((n) => n + 1)
  }
  const open = useStore(model.client.conn).state === "open"
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a retry trigger the body does not read
  useEffect(() => {
    if (open)
      requestRemembered<SandboxStatus>(model, statusOp).then(
        (next) => {
          setStatus(next)
          setStale(false)
        },
        (err: unknown) => {
          setStale(false)
          setFailed(err instanceof Error ? err.message : String(err))
        },
      )
  }, [model, open, attempt, statusOp])
  const look = status ? staleClass(stale) : ""

  const send = async (op: string, args: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(remember(model, statusOp, undefined, await model.client.request<SandboxStatus>(op, args)))
      setStale(false)
      setKey("")
      setConfirming(false)
      connectorsChanged.set(connectorsChanged.get() + 1)
      void requestRemembered(model, "machines.list").catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      throw err
    } finally {
      setBusy(false)
    }
  }
  const connect = () => key.trim() && void send(`${provider}.connect`, { apiKey: key }).catch(() => {})
  const github = (allow: boolean) => send(`${provider}.github`, { allow })
  const disconnect = () => void send(`${provider}.disconnect`, {}).catch(() => {})
  /* act-ok: 3 size buttons have busy */
  const pickSize = (next: SandboxSize) => void send("daytona.size", { size: next }).catch(() => {})

  const toggle = status?.key && status.github !== null
  const sizePicker =
    provider === "daytona" && status?.key ? (
      <div data-field="daytona-size">
        <p className={`m-0 ${SETTINGS_NOTE}`}>{c("daytonaSizeAsk")}</p>
        <div className={SETTINGS_ACTIONS}>
          {SIZES.map((one) => (
            <Button
              key={one}
              aria-pressed={status.size === one}
              className="aria-pressed:border-primary"
              busy={busy}
              onClick={() => pickSize(one)}
            >
              {c(`daytonaSize_${one}`)}
            </Button>
          ))}
        </div>
      </div>
    ) : null
  if (narrow) {
    return (
      <div className={look} aria-busy={(status && stale) || undefined}>
        <PhoneGroup>
          <PhoneConnectorHeader
            icon={<Icon name="cloud-computing" size="xl" />}
            title={c(`${provider}Title`)}
            badge={status?.key ? c(`${provider}From.${status.key}`) : undefined}
            note={c(`${provider}Hint`)}
          />
          {example && (
            <CardFold open={!status?.key} row>
              {example}
            </CardFold>
          )}
          {!status && (
            <SectionPending failed={failed !== null} error={failed ?? ""} rows={2} className="px-3" onRetry={retry} />
          )}
          <CardFold open={!!status && !status.key} row>
            <input
              className={INPUT}
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={c(`${provider}KeyField`)}
              placeholder={c(`${provider}KeyField`)}
              value={key}
              disabled={busy}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && connect()}
            />
            <p className={`m-0 ${SETTINGS_NOTE}`}>
              {c(`${provider}GetKey`)}{" "}
              <a href={KEY_URL[provider]} target="_blank" rel="noreferrer">
                {LINK_LABEL[provider]}
              </a>
            </p>
          </CardFold>
          {status && !status.key && (
            <PhoneConnectorActionRow tone="accent" disabled={busy || !key.trim()} onClick={connect}>
              {busy ? c(`${provider}Checking`) : c(`${provider}Connect`)}
            </PhoneConnectorActionRow>
          )}
          {error && (
            <div className="px-3 py-2">
              <ErrorLine>{error}</ErrorLine>
            </div>
          )}
          {status?.key && status.github === null && (
            <>
              <div className="px-3 py-2" data-field={`${provider}-github`}>
                <p className="m-0 font-sans text-meta text-muted-foreground">{c(`${provider}GithubAsk`)}</p>
              </div>
              <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => void github(true).catch(() => {})}>
                {c(`${provider}GithubAllow`)}
              </PhoneConnectorActionRow>
              <PhoneConnectorActionRow disabled={busy} onClick={() => void github(false).catch(() => {})}>
                {c(`${provider}GithubDeny`)}
              </PhoneConnectorActionRow>
            </>
          )}
          {toggle && (
            <div className="flex min-h-12 items-center gap-3 px-3 py-2" data-field={`${provider}-github`}>
              <span className="min-w-0 flex-1 font-sans text-meta leading-snug text-muted-foreground">
                {c(status.github ? `${provider}GithubOn` : `${provider}GithubOff`)}
              </span>
              <Switch
                on={status.github === true}
                aria-label={c(status.github ? `${provider}GithubStop` : `${provider}GithubAllow`)}
                onFlip={github}
              />
            </div>
          )}
          {sizePicker && <div className="px-3 py-2">{sizePicker}</div>}
          {status?.key === "saved" && (
            <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
              {c("disconnect")}
            </PhoneConnectorActionRow>
          )}
        </PhoneGroup>
        {confirming && status?.key === "saved" && (
          <ConfirmInline
            title={c(`${provider}Title`)}
            body={c(`${provider}DisconnectBody`)}
            action={c("disconnect")}
            busy={busy}
            onConfirm={disconnect}
            onCancel={() => setConfirming(false)}
          />
        )}
      </div>
    )
  }
  return (
    <div className={`${bentoCardClass()} ${look}`} aria-busy={(status && stale) || undefined}>
      <CardHead
        mark={<Icon name="cloud-computing" size="xl" />}
        name={c(`${provider}Title`)}
        badge={
          status?.key && <span className="text-meta text-muted-foreground">{c(`${provider}From.${status.key}`)}</span>
        }
        note={c(`${provider}Hint`)}
      >
        {status?.key && (
          <MoreButton
            label={t("settings.connectors.moreFor", { name: c(`${provider}Title`) })}
            disabled={busy}
            items={[
              ...(toggle
                ? [
                    {
                      label: c(status.github ? `${provider}GithubStop` : `${provider}GithubAllow`),
                      run: () => void github(!status.github).catch(() => {}),
                    },
                  ]
                : []),
              ...(status.key === "saved"
                ? [{ label: c("disconnect"), danger: true, run: () => setConfirming(true) }]
                : []),
            ]}
          />
        )}
      </CardHead>
      {example && <CardFold open={!status?.key}>{example}</CardFold>}
      {!status && <SectionPending failed={failed !== null} error={failed ?? ""} rows={1} row="h-8" onRetry={retry} />}
      <CardFold open={!!status && !status.key}>
        <div className="flex min-w-0 items-stretch gap-2">
          <input
            className={`${INPUT} min-w-0 flex-1`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={c(`${provider}KeyField`)}
            placeholder={c(`${provider}KeyField`)}
            value={key}
            disabled={busy}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
          />
          <Button tone="primary" busy={busy} disabled={!key.trim()} onClick={connect}>
            {busy ? c(`${provider}Checking`) : c(`${provider}Connect`)}
          </Button>
        </div>
        <p className={`m-0 ${SETTINGS_NOTE}`}>
          {c(`${provider}GetKey`)}{" "}
          <a href={KEY_URL[provider]} target="_blank" rel="noreferrer">
            {LINK_LABEL[provider]}
          </a>
        </p>
      </CardFold>
      {confirming && status?.key === "saved" && (
        <ConfirmInline
          body={c(`${provider}DisconnectBody`)}
          action={c("disconnect")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={disconnect}
        />
      )}
      <ErrorLine>{error}</ErrorLine>
      {status?.key && status.github === null && (
        <div className={CONFIRM_INLINE} data-field={`${provider}-github`}>
          <p>{c(`${provider}GithubAsk`)}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button busy={busy} onClick={() => void github(true).catch(() => {})}>
              {c(`${provider}GithubAllow`)}
            </Button>
            <Button busy={busy} onClick={() => void github(false).catch(() => {})}>
              {c(`${provider}GithubDeny`)}
            </Button>
          </div>
        </div>
      )}
      {toggle && (
        <p className={`m-0 ${SETTINGS_NOTE}`} data-field={`${provider}-github`}>
          {c(status.github ? `${provider}GithubOn` : `${provider}GithubOff`)}
        </p>
      )}
      {sizePicker}
    </div>
  )
}
