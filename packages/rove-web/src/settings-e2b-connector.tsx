import { IconCloudComputing } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { connectorsChanged } from "./connectors-status.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { Button } from "./ui/button.tsx"
import {
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CARD_NAME_LINE,
  CONFIRM_INLINE,
  SETTINGS_ACTIONS,
  SETTINGS_GROUP_LABEL,
  SETTINGS_INPUT,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  SETTINGS_VALUE,
  bentoCardClass,
} from "./ui/settings.ts"

export interface E2bStatus {
  readonly key: "env" | "saved" | "dotenv" | null
  readonly github: boolean | null
}

const c = (key: string): string => t(`settings.connectors.${key}`)

export function E2bConnector({ model }: { model: AppModel }) {
  const [status, setStatus] = useState<E2bStatus | null>(() => lastReply<E2bStatus>(model, "e2b.status") ?? null)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const open = useStore(model.client.conn).state === "open"
  useEffect(() => {
    if (open) requestRemembered<E2bStatus>(model, "e2b.status").then(setStatus, () => {})
  }, [model, open])

  const send = async (op: string, args: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await model.client.request<E2bStatus>(op, args))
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
  return (
    <section className="flex flex-col pt-4">
      <h2 className={SETTINGS_GROUP_LABEL}>{c("sandboxes")}</h2>
      <div className={bentoCardClass()}>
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
          {status && !status.key && (
            <span className="flex min-w-0 items-center gap-2.5">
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
    </section>
  )
}
