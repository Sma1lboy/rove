import { IconCloudComputing } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { connectorsChanged } from "./connectors-status.ts"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { SectionPending } from "./settings-rows.tsx"
import { useStore } from "./store.ts"
import { Button } from "./ui/button.tsx"
import { PhoneConfirmSheet, PhoneConnectorActionRow, PhoneConnectorHeader } from "./ui/connectors-phone.tsx"
import { PhoneGroup } from "./ui/phone.tsx"
import {
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CARD_NAME_LINE,
  CONFIRM_INLINE,
  SETTINGS_ACTIONS,
  SETTINGS_INPUT,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  SETTINGS_VALUE,
  bentoCardClass,
} from "./ui/settings.ts"
import { staleClass } from "./ui/stale.tsx"
import { Switch } from "./ui/switch.tsx"

export interface E2bStatus {
  readonly key: "env" | "saved" | "dotenv" | null
  readonly github: boolean | null
}

const c = (key: string): string => t(`settings.connectors.${key}`)

export function E2bConnector({ model }: { model: AppModel }) {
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
      setStatus(await model.client.request<E2bStatus>(op, args))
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
            icon={<IconCloudComputing className="size-7 flex-none" stroke={1.5} aria-hidden="true" />}
            title={c("e2bTitle")}
            badge={status?.key ? c(`e2bFrom.${status.key}`) : undefined}
            note={c("e2bHint")}
          />
          {!status && (
            <SectionPending failed={failed !== null} error={failed ?? ""} rows={2} className="px-3" onRetry={retry} />
          )}
          {status && !status.key && (
            <>
              <div className="flex flex-col gap-2 px-3 py-2.5">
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
              </div>
              <PhoneConnectorActionRow tone="accent" disabled={busy || !key.trim()} onClick={connect}>
                {busy ? c("e2bChecking") : c("e2bConnect")}
              </PhoneConnectorActionRow>
            </>
          )}
          {error && (
            <div className="px-3 py-2.5">
              <p className="m-0 text-meta text-error">※ {error}</p>
            </div>
          )}
          {status?.key && status.github === null && (
            <>
              <div className="px-3 py-2.5" data-field="e2b-github">
                <p className="m-0 font-sans text-meta text-muted">{c("e2bGithubAsk")}</p>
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
              <span className="min-w-0 flex-1 font-sans text-meta leading-snug text-muted">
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
      <div className={CARD_HEAD}>
        <span className={CARD_HEAD_TITLE}>
          <IconCloudComputing className="size-7 flex-none" stroke={1.5} aria-hidden="true" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className={CARD_NAME_LINE}>
              <span className={SETTINGS_NAME}>{c("e2bTitle")}</span>
              {status?.key && <span className={SETTINGS_VALUE}>{c(`e2bFrom.${status.key}`)}</span>}
            </span>
            <span className={SETTINGS_NOTE}>{c("e2bHint")}</span>
          </span>
        </span>
        {status?.key && (
          <span className="flex flex-none items-center gap-2.5">
            {toggle && (
              <Button variant="action" disabled={busy} onClick={() => github(!status.github)}>
                {c(status.github ? "e2bGithubStop" : "e2bGithubAllow")}
              </Button>
            )}
            {status.key === "saved" && (
              <Button variant="action" disabled={busy} onClick={() => setConfirming(true)}>
                {c("disconnect")}
              </Button>
            )}
          </span>
        )}
        {!status && (
          <SectionPending
            failed={failed !== null}
            error={failed ?? ""}
            rows={1}
            row="h-8"
            className="w-56"
            onRetry={retry}
          />
        )}
        {status && !status.key && (
          <span className="flex min-w-0 items-stretch gap-2.5">
            <input
              className={`${SETTINGS_INPUT} w-56 w-narrow:min-w-0 w-narrow:flex-1`}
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
            <Button variant="filled" disabled={busy || !key.trim()} onClick={connect}>
              {busy ? c("e2bChecking") : c("e2bConnect")}
            </Button>
          </span>
        )}
      </div>
      {status && !status.key && (
        <p className={`m-0 ${SETTINGS_NOTE}`}>
          {c("e2bGetKey")}{" "}
          <a href="https://e2b.dev/dashboard?tab=keys" target="_blank" rel="noreferrer">
            e2b.dev
          </a>
        </p>
      )}
      {confirming && status?.key === "saved" && (
        <div className={CONFIRM_INLINE}>
          <p>{c("e2bDisconnectBody")}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button onClick={() => setConfirming(false)}>{t("dialog.cancel")}</Button>
            <Button variant="danger" disabled={busy} onClick={disconnect}>
              {c("disconnect")}
            </Button>
          </div>
        </div>
      )}
      {error && <p className="m-0 text-meta text-error">※ {error}</p>}
      {status?.key && status.github === null && (
        <div className={CONFIRM_INLINE} data-field="e2b-github">
          <p>{c("e2bGithubAsk")}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button disabled={busy} onClick={() => github(true)}>
              {c("e2bGithubAllow")}
            </Button>
            <Button variant="filled" disabled={busy} onClick={() => github(false)}>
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
