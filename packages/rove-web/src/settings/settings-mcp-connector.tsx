import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { FACTS, Fact } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { CopiedLabel, CopiedNote, CopyButton, useCopied } from "../ui/controls/copy-button.tsx"
import { Select } from "../ui/controls/select.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  PhoneConfirmSheet,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorSection,
} from "../ui/pages/connectors-phone.tsx"
import { BENTO, bentoCardClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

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

export function McpConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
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

  const config = async () =>
    status && clientJsonSnippet(status, status.enabled ? (token ?? (await fetchToken())) : null)
  const configCopy = useCopied()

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
        <PhoneConnectorSection>
          <div className={look} aria-busy={busyAria}>
            <PhoneGroup>
              <PhoneConnectorHeader
                icon={<Icon name="plug-connected" size="xl" />}
                title={c("mcpTitle")}
                badge={badge}
                note={c("mcpNote")}
              />
              {example && (
                <CardFold open={!status?.enabled} row>
                  {example}
                </CardFold>
              )}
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
                      <span className="font-sans text-meta text-muted-foreground">{c("mcpEndpoint")}</span>
                      <code className="select-all break-all font-mono text-meta text-ink">{status.endpointUrl}</code>
                    </div>
                  )}
                  {status.lastError && (
                    <div className="px-3 py-2.5">
                      <p className="m-0 text-meta text-error">{status.lastError}</p>
                    </div>
                  )}
                  <PhoneConnectorActionRow tone="accent" disabled={busy} onClick={() => void configCopy.copy(config)}>
                    <CopiedLabel done={configCopy.done}>{c("mcpCopyConfig")}</CopiedLabel>
                  </PhoneConnectorActionRow>
                  <CopiedNote done={configCopy.done} />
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
    <section>
      <div className={BENTO}>
        <div className={`${bentoCardClass(true)} ${look}`} aria-busy={busyAria}>
          <CardHead
            mark={<Icon name="plug-connected" size="xl" />}
            name={c("mcpTitle")}
            badge={badge && <span className="text-meta text-muted-foreground">{badge}</span>}
            note={c("mcpNote")}
          >
            <Switch
              on={status?.enabled === true}
              disabled={busy || !status}
              aria-label={c("mcpToggle")}
              onClick={() => status && void configure({ enabled: !status.enabled })}
            />
          </CardHead>
          {example && <CardFold open={!status?.enabled}>{example}</CardFold>}
          {!status && <SectionPending failed={failed !== null} error={failed ?? ""} rows={3} onRetry={retry} />}
          {status && (
            <dl className={`${FACTS} pl-10 w-narrow:pl-0`}>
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
                <CopyButton label={c("inboxCopy")} text={stdioCommand(status.mode)}>
                  {c("inboxCopy")}
                </CopyButton>
              </Fact>
              {status.enabled && (
                <>
                  <Fact term={c("mcpEndpoint")}>
                    <code className="min-w-0 select-all break-all">
                      {status.endpointUrl ?? `http://${status.host}:${status.configuredPort}/mcp`}
                    </code>
                    {status.endpointUrl && (
                      <CopyButton label={c("inboxCopy")} text={status.endpointUrl}>
                        {c("inboxCopy")}
                      </CopyButton>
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
                <CopyButton disabled={busy} label={c("mcpCopyConfig")} text={config}>
                  {c("mcpCopyConfig")}
                </CopyButton>
              </Fact>
            </dl>
          )}
          {status?.lastError && <p className="m-0 text-meta text-error">{status.lastError}</p>}
          {confirmRotate && (
            <ConfirmInline
              body={c("mcpRotateBody")}
              action={c("mcpRotate")}
              busy={busy}
              onCancel={() => setConfirmRotate(false)}
              onConfirm={() => void rotateToken()}
            />
          )}
        </div>
      </div>
    </section>
  )
}
