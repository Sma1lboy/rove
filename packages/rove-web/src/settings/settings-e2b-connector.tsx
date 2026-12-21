import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { CONFIRM_INLINE } from "@sma1lboy/rove-ui/confirm-inline.tsx"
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
import { SectionPending } from "../ui/controls/stale.tsx"
import { PhoneConfirmSheet, PhoneConnectorActionRow, PhoneConnectorHeader } from "../ui/pages/connectors-phone.tsx"
import { SETTINGS_ACTIONS, SETTINGS_INPUT, bentoCardClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

export interface E2bStatus {
  readonly key: "env" | "saved" | "dotenv" | null
  readonly github: boolean | null
}

const c = (key: string): string => t(`settings.connectors.${key}`)

export function E2bConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
  const narrow = useNarrow()
  const [status, setStatus] = useState<E2bStatus | null>(() => lastReply<E2bStatus>(model, "e2b.status") ?? null)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [stale, setStale] = useState(() => lastReply(model, "e2b.status") !== undefined)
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
      requestRemembered<E2bStatus>(model, "e2b.status").then(
        (next) => {
          setStatus(next)
          setStale(false)
        },
        (err: unknown) => {
          setStale(false)
          setFailed(err instanceof Error ? err.message : String(err))
        },
      )
  }, [model, open, attempt])
  const look = status ? staleClass(stale) : ""

  const send = async (op: string, args: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(remember(model, "e2b.status", undefined, await model.client.request<E2bStatus>(op, args)))
      setStale(false)
      setKey("")
      setConfirming(false)
      connectorsChanged.set(connectorsChanged.get() + 1)
      void requestRemembered(model, "machines.list").catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const connect = () => key.trim() && void send("e2b.connect", { apiKey: key })
  const github = (allow: boolean) => void send("e2b.github", { allow })
  const disconnect = () => void send("e2b.disconnect", {})

  const toggle = status?.key && status.github !== null
  if (narrow) {
    return (
      <div className={look} aria-busy={(status && stale) || undefined}>
        <PhoneGroup>
          <PhoneConnectorHeader
            icon={<Icon name="cloud-computing" size="xl" />}
            title={c("e2bTitle")}
            badge={status?.key ? c(`e2bFrom.${status.key}`) : undefined}
            note={c("e2bHint")}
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
              className={`${SETTINGS_INPUT} w-full text-display`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={c("e2bKeyField")}
              placeholder={c("e2bKeyField")}
              value={key}
              disabled={busy}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && connect()}
            />
            <p className={`m-0 ${SETTINGS_NOTE}`}>
              {c("e2bGetKey")}{" "}
              <a href="https://e2b.dev/dashboard?tab=keys" target="_blank" rel="noreferrer">
                e2b.dev
              </a>
            </p>
          </CardFold>
          {status && !status.key && (
            <PhoneConnectorActionRow tone="accent" disabled={busy || !key.trim()} onClick={connect}>
              {busy ? c("e2bChecking") : c("e2bConnect")}
            </PhoneConnectorActionRow>
          )}
          {error && (
            <div className="px-3 py-2.5">
              <ErrorLine className="m-0 text-meta">{error}</ErrorLine>
            </div>
          )}
          {status?.key && status.github === null && (
            <>
              <div className="px-3 py-2.5" data-field="e2b-github">
                <p className="m-0 font-sans text-meta text-muted-foreground">{c("e2bGithubAsk")}</p>
              </div>
              <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => github(true)}>
                {c("e2bGithubAllow")}
              </PhoneConnectorActionRow>
              <PhoneConnectorActionRow disabled={busy} onClick={() => github(false)}>
                {c("e2bGithubDeny")}
              </PhoneConnectorActionRow>
            </>
          )}
          {toggle && (
            <div className="flex min-h-12 items-center gap-3 px-3 py-2.5" data-field="e2b-github">
              <span className="min-w-0 flex-1 font-sans text-meta leading-snug text-muted-foreground">
                {c(status.github ? "e2bGithubOn" : "e2bGithubOff")}
              </span>
              <Switch
                on={status.github === true}
                disabled={busy}
                aria-label={c(status.github ? "e2bGithubStop" : "e2bGithubAllow")}
                onClick={() => github(!status.github)}
              />
            </div>
          )}
          {status?.key === "saved" && (
            <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
              {c("disconnect")}
            </PhoneConnectorActionRow>
          )}
        </PhoneGroup>
        {confirming && status?.key === "saved" && (
          <PhoneConfirmSheet
            title={c("e2bTitle")}
            body={c("e2bDisconnectBody")}
            confirmLabel={c("disconnect")}
            cancelLabel={t("dialog.cancel")}
            busy={busy}
            onConfirm={disconnect}
            onClose={() => setConfirming(false)}
          />
        )}
      </div>
    )
  }
  return (
    <div className={`${bentoCardClass()} ${look}`} aria-busy={(status && stale) || undefined}>
      <CardHead
        mark={<Icon name="cloud-computing" size="xl" />}
        name={c("e2bTitle")}
        badge={status?.key && <span className="text-meta text-muted-foreground">{c(`e2bFrom.${status.key}`)}</span>}
        note={c("e2bHint")}
      >
        {status?.key && (
          <span className="flex flex-none items-center gap-2.5">
            {toggle && (
              <Button disabled={busy} onClick={() => github(!status.github)}>
                {c(status.github ? "e2bGithubStop" : "e2bGithubAllow")}
              </Button>
            )}
            {status.key === "saved" && (
              <Button disabled={busy} onClick={() => setConfirming(true)}>
                {c("disconnect")}
              </Button>
            )}
          </span>
        )}
      </CardHead>
      {example && <CardFold open={!status?.key}>{example}</CardFold>}
      {!status && <SectionPending failed={failed !== null} error={failed ?? ""} rows={1} row="h-8" onRetry={retry} />}
      <CardFold open={!!status && !status.key}>
        <div className="flex min-w-0 items-stretch gap-2.5">
          <input
            className={`${SETTINGS_INPUT} min-w-0 flex-1`}
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={c("e2bKeyField")}
            placeholder={c("e2bKeyField")}
            value={key}
            disabled={busy}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
          />
          <Button tone="primary" disabled={busy || !key.trim()} onClick={connect}>
            {busy ? c("e2bChecking") : c("e2bConnect")}
          </Button>
        </div>
        <p className={`m-0 ${SETTINGS_NOTE}`}>
          {c("e2bGetKey")}{" "}
          <a href="https://e2b.dev/dashboard?tab=keys" target="_blank" rel="noreferrer">
            e2b.dev
          </a>
        </p>
      </CardFold>
      {confirming && status?.key === "saved" && (
        <ConfirmInline
          body={c("e2bDisconnectBody")}
          action={c("disconnect")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={disconnect}
        />
      )}
      <ErrorLine className="m-0 text-meta">{error}</ErrorLine>
      {status?.key && status.github === null && (
        <div className={CONFIRM_INLINE} data-field="e2b-github">
          <p>{c("e2bGithubAsk")}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button disabled={busy} onClick={() => github(true)}>
              {c("e2bGithubAllow")}
            </Button>
            <Button tone="primary" disabled={busy} onClick={() => github(false)}>
              {c("e2bGithubDeny")}
            </Button>
          </div>
        </div>
      )}
      {toggle && (
        <p className={`m-0 ${SETTINGS_NOTE}`} data-field="e2b-github">
          {c(status.github ? "e2bGithubOn" : "e2bGithubOff")}
        </p>
      )}
    </div>
  )
}
