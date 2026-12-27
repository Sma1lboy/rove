import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { usePagePorts } from "../sessions/ports-strip.tsx"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import {
  BROWSER_ACTIVITY_DOT,
  BROWSER_ACTIVITY_PILL,
  BROWSER_ERROR_ACTIONS,
  BROWSER_ERROR_CARD,
  BROWSER_PROGRESS_BAR,
  BROWSER_PROGRESS_TRACK,
  PANEL_BANNER,
  SIDE_EMPTY,
  SIDE_EMPTY_LIST,
} from "../ui/shell/panel.ts"
import { openBrowserImportWizard } from "./browser-import-wizard.tsx"
import type { ProxyFrameState } from "./browser-proxy-frame.ts"
import { hasDesktopBrowser } from "./desktop-browser.ts"
import { approveProxyPort } from "./preview/approved-ports.ts"
import type { PortHome } from "./preview/port-home.ts"

export function actionLabel(action: string): string {
  const key = action.toLowerCase()
  if (key === "nav" || key === "navigate" || key === "goto") return t("browser.actionNav")
  if (key === "click" || key === "hover") return t("browser.actionClick")
  if (key === "type" || key === "fill" || key === "press" || key === "select") return t("browser.actionType")
  if (key === "scroll") return t("browser.actionScroll")
  if (key === "snap" || key === "snapshot" || key === "screenshot" || key === "eval" || key === "fetch") {
    return t("browser.actionRead")
  }
  return t("browser.actionWorking")
}

export function BrowserActivityPill({ action }: { action: string }) {
  return (
    <output className={BROWSER_ACTIVITY_PILL} data-browser-activity={action}>
      <span className={BROWSER_ACTIVITY_DOT} aria-hidden="true" />
      <span className="truncate">{actionLabel(action)}</span>
    </output>
  )
}

export function BrowserHandoffBanner({
  reason,
  onHandBack,
  onDismiss,
}: {
  reason: string
  onHandBack: () => void
  onDismiss: () => void
}) {
  return (
    <output className={PANEL_BANNER} data-browser-handoff="">
      <span className="min-w-0 flex-1 truncate">
        <strong className="font-medium">{t("browser.handoffBanner")}</strong>
        {` · ${reason}`}
      </span>
      <div className="flex flex-none items-center gap-1">
        <Button size="sm" tone="primary" onClick={onHandBack}>
          {t("browser.handBackToAgent")}
        </Button>
        <Button variant="icon" size="sm" title={t("panel.close")} aria-label={t("panel.close")} onClick={onDismiss}>
          <Icon name="close" size="xs" />
        </Button>
      </div>
    </output>
  )
}

export function BrowserProgressBar({ loading }: { loading: boolean }) {
  return (
    <div
      className={`${BROWSER_PROGRESS_TRACK} ${loading ? "opacity-100" : "opacity-0"}`}
      data-browser-loading={loading ? "true" : "false"}
      aria-hidden="true"
    >
      {loading && <div className={BROWSER_PROGRESS_BAR} />}
    </div>
  )
}

export function ProxyErrorCard({
  proxy: { code, host, error, kind },
  machine,
  onRetry,
}: {
  machine: string
  proxy: Extract<ProxyFrameState, { status: "error" }>
  onRetry: () => void
}) {
  return (
    <div className={BROWSER_ERROR_CARD}>
      <p>
        {code === "PORT_UNSUPPORTED"
          ? t(kind === "relay" ? "browser.farRelay" : kind === "behind" ? "browser.farBehind" : "browser.farSandbox", {
              host,
              machine,
            })
          : code === "MACHINE_UNREACHABLE"
            ? t("browser.farAway", { host, machine })
            : code === "PORT_BLOCKED"
              ? t("browser.proxyBlocked", { host })
              : code === "SW_UNAVAILABLE"
                ? t("browser.proxyNeedsSw", { host })
                : code === "PREVIEW_ADDRESS"
                  ? t("browser.previewAddress", { host })
                  : t("browser.proxyFailed", { host, error })}
      </p>
      {code !== "PORT_UNSUPPORTED" && code !== "PORT_BLOCKED" && code !== "SW_UNAVAILABLE" && (
        <Button tone="primary" onClick={onRetry}>
          {t("browser.proxyRetry")}
        </Button>
      )}
    </div>
  )
}

export function BrowserErrorCard({
  message,
  retryable,
  externalHref,
  onRetry,
}: {
  message: string
  retryable: boolean
  externalHref: string | null
  onRetry: () => void
}) {
  return (
    <div className={BROWSER_ERROR_CARD} data-browser-error="">
      <p>{message}</p>
      {(retryable || externalHref) && (
        <div className={BROWSER_ERROR_ACTIONS}>
          {retryable && (
            <Button tone="primary" onClick={onRetry}>
              {t("browser.retry")}
            </Button>
          )}
          {externalHref && (
            <a className={buttonClass()} href={externalHref} target="_blank" rel="noopener noreferrer">
              <Icon name="external" />
              {t("browser.openExternal")}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export function BlankTab(props: {
  model: AppModel
  taskId: string
  active: boolean
  hostKey?: string
  home?: PortHome
  onOpen: (url: string) => void
}) {
  const ports = usePagePorts(props.model, props.taskId, props.active)
  return (
    <div className={SIDE_EMPTY}>
      {ports.length > 0 && (
        <div className={SIDE_EMPTY_LIST}>
          {ports.map((p) => (
            <button // ui-ok: a list row in the row recipe (`rowClass`), as in the Files tree
              type="button"
              key={p.port}
              className={rowClass({ size: "file" })}
              title={p.url}
              onClick={() => {
                approveProxyPort(p.port, props.hostKey, props.home?.machine)
                props.onOpen(p.url)
              }}
            >
              <span className={ROW_TITLE}>{p.command}</span>
              <span className="flex-none text-subtle">{`:${p.port}`}</span>
            </button>
          ))}
        </div>
      )}
      <p>{t(ports.length > 0 ? "browser.empty" : "browser.emptyPorts")}</p>
      {hasDesktopBrowser() && (
        <Button onClick={() => void openBrowserImportWizard()}>{t("browserImport.emptyTabAction")}</Button>
      )}
    </div>
  )
}
