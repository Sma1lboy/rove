import { IconPlugConnected } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { SectionPending } from "./settings-rows.tsx"
import { useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import {
  PhoneConfirmSheet,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorSection,
} from "./ui/connectors-phone.tsx"
import { Fact } from "./ui/fact.tsx"
import { PhoneGroup } from "./ui/phone.tsx"
import { Select } from "./ui/select.tsx"
import {
  BENTO,
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CARD_NAME_LINE,
  CONFIRM_INLINE,
  ENG_FACTS,
  SETTINGS_ACTIONS,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  SETTINGS_VALUE,
  bentoCardClass,
} from "./ui/settings.ts"
import { staleClass } from "./ui/stale.tsx"
import { Switch } from "./ui/switch.tsx"

type McpMode = "readonly" | "standard" | "full"

interface McpStatus {
  readonly enabled: boolean
  readonly running: boolean
  readonly host: string
  readonly configuredPort: number
  readonly port: number | null
  readonly endpointUrl: string | null
  readonly mode: McpMode
  readonly tokenConfigured: boolean
  readonly lastError: string | null
}

interface McpTokenReply {
  readonly token: string
  readonly endpointUrl: string
}

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

function copyText(text: string): void {
  navigator.clipboard.writeText(text).then(
    () => toast(c("mcpCopied")),
    () => {},
  )
}

function clientJsonSnippet(status: McpStatus, token: string | null): string {
  if (status.enabled && status.endpointUrl) {
    return JSON.stringify(
      {
        mcpServers: {
          rove: {
            type: "http",
            url: status.endpointUrl,
            headers: {
              Authorization: `Bearer ${token ?? "<YOUR_ROVE_MCP_TOKEN>"}`,
            },
          },
        },
      },
      null,
      2,
    )
  }
  const args = status.mode === "full" ? ["mcp"] : ["mcp", "serve", "--mode", status.mode]
  return JSON.stringify({ mcpServers: { rove: { command: "rove", args } } }, null, 2)
}

function stdioCommand(mode: McpMode): string {
  return mode === "full" ? "rove mcp" : `rove mcp serve --mode ${mode}`
}

export function McpConnector({ model }: { model: AppModel }) {
  const narrow = useNarrow()
  const { client } = model
  const open = useStore(client.conn).state === "open"
  const [status, setStatus] = useState<McpStatus | null>(() => lastReply<McpStatus>(client, "mcp.status") ?? null)
  const [stale, setStale] = useState(() => lastReply(client, "mcp.status") !== undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)

  const reload = () =>
    requestRemembered<McpStatus>(client, "mcp.status").then(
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
  const look = status ? staleClass(stale) : ""
  const busyAria = (status && stale) || undefined

  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when connected
  useEffect(() => {
    if (open) void reload()
  }, [client, open])

  const configure = async (patch: { enabled?: boolean; mode?: McpMode }) => {
    setBusy(true)
    try {
      const next = await client.request<McpStatus>("mcp.configure", patch)
      setStatus(next)
      setStale(false)
      if (!next.enabled) setToken(null)
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setBusy(false)
    }
  }

  const fetchToken = async (): Promise<string | null> => {
    setBusy(true)
    try {
      const reply = await client.request<McpTokenReply>("mcp.token", {})
      setToken(reply.token)
      return reply.token
    } catch (err) {
      toast(errorText(err), "error")
      return null
    } finally {
      setBusy(false)
    }
  }

  const rotateToken = async () => {
    setBusy(true)
    try {
      const reply = await client.request<McpTokenReply>("mcp.rotateToken", {})
      setToken(reply.token)
      setConfirmRotate(false)
      toast(c("mcpRotated"))
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setBusy(false)
    }
  }

  const copyConfig = async () => {
    if (!status) return
    const activeToken = status.enabled ? (token ?? (await fetchToken())) : null
    copyText(clientJsonSnippet(status, activeToken))
  }

  const modePicks = [
    { value: "full", label: c("mcpModeFull") },
    { value: "standard", label: c("mcpModeStandard") },
    { value: "readonly", label: c("mcpModeReadonly") },
  ]

  const badge = !status
    ? undefined
    : status.running
      ? c("mcpListening")
      : status.enabled
        ? c("mcpStopped")
        : c("mcpOff")

  if (narrow) {
    return (
      <>
        <PhoneConnectorSection label={c("mcp")} hint={c("mcpHint")}>
          <div className={look} aria-busy={busyAria}>
            <PhoneGroup>
              <PhoneConnectorHeader
                icon={<IconPlugConnected className="size-7 flex-none" stroke={1.5} aria-hidden="true" />}
                title={c("mcpTitle")}
                badge={badge}
                note={c("mcpNote")}
              />
              {!status && (
                <SectionPending
                  failed={failed !== null}
                  error={failed ?? ""}
                  rows={3}
                  className="px-3"
                  onRetry={retry}
                />
              )}
              {status && (
                <>
                  <div className="flex min-h-12 items-center gap-3 px-3 py-2.5">
                    <span className="min-w-0 flex-1 font-sans text-body text-ink">{c("mcpToggle")}</span>
                    <Switch
                      on={status.enabled}
                      disabled={busy}
                      aria-label={c("mcpToggle")}
                      onClick={() => void configure({ enabled: !status.enabled })}
                    />
                  </div>
                  <div className="flex min-h-12 items-center justify-between gap-3 px-3 py-2.5">
                    <span className="font-sans text-body text-ink">{c("mcpMode")}</span>
                    <Select
                      label={c("mcpMode")}
                      value={status.mode}
                      picks={modePicks}
                      onPick={(value) => void configure({ mode: value as McpMode })}
                    />
                  </div>
                  {status.endpointUrl && (
                    <div className="flex flex-col gap-1 px-3 py-2.5">
                      <span className="font-sans text-meta text-muted">{c("mcpEndpoint")}</span>
                      <code className="select-all break-all font-mono text-meta text-ink">{status.endpointUrl}</code>
                    </div>
                  )}
                  {status.lastError && (
                    <div className="px-3 py-2.5">
                      <p className="m-0 text-meta text-error">{status.lastError}</p>
                    </div>
                  )}
                  <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => void copyConfig()}>
                    {c("mcpCopyConfig")}
                  </PhoneConnectorActionRow>
                  {status.enabled && (
                    <PhoneConnectorActionRow tone="danger" disabled={busy} onClick={() => setConfirmRotate(true)}>
                      {c("mcpRotate")}
                    </PhoneConnectorActionRow>
                  )}
                </>
              )}
            </PhoneGroup>
          </div>
        </PhoneConnectorSection>
        {confirmRotate && (
          <PhoneConfirmSheet
            title={c("mcpTitle")}
            body={c("mcpRotateBody")}
            confirmLabel={c("mcpRotate")}
            cancelLabel={t("dialog.cancel")}
            busy={busy}
            onConfirm={() => void rotateToken()}
            onClose={() => setConfirmRotate(false)}
          />
        )}
      </>
    )
  }

  return (
    <section className="flex flex-col pt-4">
      <h2 className={SETTINGS_GROUP_LABEL}>{c("mcp")}</h2>
      <p className={SETTINGS_GROUP_HINT}>{c("mcpHint")}</p>
      <div className={BENTO}>
        <div className={`${bentoCardClass(true)} ${look}`} aria-busy={busyAria}>
          <div className={CARD_HEAD}>
            <span className={CARD_HEAD_TITLE}>
              <IconPlugConnected className="size-7 flex-none" stroke={1.5} aria-hidden="true" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={CARD_NAME_LINE}>
                  <span className={SETTINGS_NAME}>{c("mcpTitle")}</span>
                  {badge && <span className={SETTINGS_VALUE}>{badge}</span>}
                </span>
                <span className={SETTINGS_NOTE}>{c("mcpNote")}</span>
              </span>
            </span>
            <Switch
              on={status?.enabled === true}
              disabled={busy || !status}
              aria-label={c("mcpToggle")}
              onClick={() => status && void configure({ enabled: !status.enabled })}
            />
          </div>
          {!status && <SectionPending failed={failed !== null} error={failed ?? ""} rows={3} onRetry={retry} />}
          {status && (
            <dl className={ENG_FACTS}>
              <Fact term={c("mcpMode")}>
                <Select
                  label={c("mcpMode")}
                  value={status.mode}
                  picks={modePicks}
                  onPick={(value) => void configure({ mode: value as McpMode })}
                />
              </Fact>
              <Fact term={c("mcpStdio")}>
                <code className="min-w-0 select-all break-all">{stdioCommand(status.mode)}</code>
                <Button onClick={() => copyText(stdioCommand(status.mode))}>{c("inboxCopy")}</Button>
              </Fact>
              {status.enabled && (
                <>
                  <Fact term={c("mcpEndpoint")}>
                    <code className="min-w-0 select-all break-all">
                      {status.endpointUrl ?? `http://${status.host}:${status.configuredPort}/mcp`}
                    </code>
                    {status.endpointUrl && (
                      <Button onClick={() => copyText(status.endpointUrl as string)}>{c("inboxCopy")}</Button>
                    )}
                  </Fact>
                  <Fact term={c("mcpToken")}>
                    <code className="min-w-0 select-all break-all">{token ?? "••••••••••••••••"}</code>
                    <Button disabled={busy} onClick={() => (token ? setToken(null) : void fetchToken())}>
                      {token ? c("mcpHideToken") : c("mcpShowToken")}
                    </Button>
                    <Button disabled={busy} onClick={() => setConfirmRotate(true)}>
                      {c("mcpRotate")}
                    </Button>
                  </Fact>
                </>
              )}
              <Fact term={c("mcpSnippet")}>
                <Button variant="action" disabled={busy} onClick={() => void copyConfig()}>
                  {c("mcpCopyConfig")}
                </Button>
              </Fact>
            </dl>
          )}
          {status?.lastError && <p className="m-0 text-meta text-error">{status.lastError}</p>}
          {confirmRotate && (
            <div className={CONFIRM_INLINE}>
              <p>{c("mcpRotateBody")}</p>
              <div className={SETTINGS_ACTIONS}>
                <Button onClick={() => setConfirmRotate(false)}>{t("dialog.cancel")}</Button>
                <Button variant="danger" disabled={busy} onClick={() => void rotateToken()}>
                  {c("mcpRotate")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
