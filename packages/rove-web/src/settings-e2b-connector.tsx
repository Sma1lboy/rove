import { IconCloudComputing } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { Button } from "./ui/button.tsx"
import {
  BENTO,
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CONFIRM_INLINE,
  SETTINGS_ACTIONS,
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
  useEffect(() => {
    requestRemembered<E2bStatus>(model, "e2b.status").then(setStatus, () => {})
  }, [model])

  const send = async (op: string, args: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await model.client.request<E2bStatus>(op, args))
      setKey("")
      void requestRemembered(model, "machines.list").catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const connect = () => key.trim() && void send("e2b.connect", { apiKey: key })
  const github = (allow: boolean) => void send("e2b.github", { allow })

  return (
    <div className={BENTO}>
      <div className={bentoCardClass(true)}>
        <div className={CARD_HEAD}>
          <span className={CARD_HEAD_TITLE}>
            <IconCloudComputing className="size-7 flex-none" stroke={1.5} aria-hidden="true" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className={SETTINGS_NAME}>{c("e2bTitle")}</span>
              <span className={SETTINGS_NOTE}>{c("e2bHint")}</span>
            </span>
          </span>
          {status?.key ? (
            <span className={SETTINGS_VALUE}>{c(`e2bFrom.${status.key}`)}</span>
          ) : (
            status && (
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
            )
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
        {error && <p className="m-0 text-meta text-error">※ {error}</p>}
        {status?.key && status.github === null && (
          <div className={CONFIRM_INLINE} data-field="e2b-github">
            <p>{c("e2bGithubAsk")}</p>
            <div className={SETTINGS_ACTIONS}>
              <Button disabled={busy} onClick={() => github(false)}>
                {c("e2bGithubDeny")}
              </Button>
              <Button variant="filled" disabled={busy} onClick={() => github(true)}>
                {c("e2bGithubAllow")}
              </Button>
            </div>
          </div>
        )}
        {status?.key && status.github !== null && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2" data-field="e2b-github">
            <span className={`${SETTINGS_NOTE} min-w-0 flex-1`}>
              {c(status.github ? "e2bGithubOn" : "e2bGithubOff")}
            </span>
            <Button variant="action" disabled={busy} onClick={() => github(!status.github)}>
              {c(status.github ? "e2bGithubStop" : "e2bGithubAllow")}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
