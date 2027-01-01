import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { MenuItem } from "@sma1lboy/rove-ui/menu-items.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import type { MouseEvent } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { usePagePorts } from "../sessions/ports-strip.tsx"
import { openMenu } from "../ui.ts"
import { ROW_TITLE, rowClass } from "../ui/rail/row.ts"
import {
  BROWSER_ERROR_ACTIONS,
  BROWSER_ERROR_CARD,
  BROWSER_MORE,
  BROWSER_OWNER,
  BROWSER_PROGRESS_BAR,
  BROWSER_PROGRESS_TRACK,
  SIDE_EMPTY,
  SIDE_EMPTY_LIST,
} from "../ui/shell/panel.ts"
import { openBrowserImportWizard } from "./browser-import-wizard.tsx"
import type { ProxyFrameState } from "./browser-proxy-frame.ts"
import { type DesktopBrowserOwner, hasDesktopBrowser } from "./desktop-browser.ts"

export function BrowserOwnerSwitch({
  owner,
  onPick,
}: {
  owner: DesktopBrowserOwner
  onPick: (owner: DesktopBrowserOwner) => unknown
}) {
  return (
    <div
      className={BROWSER_OWNER}
      data-browser-owner={owner}
      title={t(owner === "agent" ? "browser.ownerTakeTip" : "browser.ownerBackTip")}
    >
      <Segmented
        label={t("browser.owner")}
        value={owner}
        picks={[
          { value: "agent", label: t("browser.ownerAgent") },
          { value: "human", label: t("browser.ownerMe") },
        ]}
        onPick={onPick}
      />
    </div>
  )
}

function foldedTools(bar: Element | null): MenuItem[] {
  const folded = [...(bar?.querySelectorAll<HTMLElement>("[data-browser-tool] :is(button, a)") ?? [])]
  return folded
    .filter((tool) => tool.offsetParent === null)
    .map((tool) => ({
      label: tool.getAttribute("aria-label") ?? "",
      ...(tool.getAttribute("aria-pressed") === "true" ? { checked: true } : {}),
      ...(tool.matches(":disabled") ? { unavailable: " " } : { run: () => tool.click() }),
    }))
    .sort((a, b) => Number("unavailable" in a) - Number("unavailable" in b))
}

export function BrowserMoreTools({ on, also }: { on: boolean; also?: readonly MenuItem[] | undefined }) {
  return (
    <div className={also ? "contents" : BROWSER_MORE}>
      <Button
        variant={on ? "iconOn" : "icon"}
        title={t("browser.moreTools")}
        aria-label={t("browser.moreTools")}
        aria-haspopup="menu"
        onClick={(e: MouseEvent) =>
          openMenu(e, [...(also ?? []), ...foldedTools((e.currentTarget as Element).closest("form"))])
        }
      >
        <Icon name="more" narrow="md" />
      </Button>
    </div>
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
  url,
  machine,
  onRetry,
}: {
  url: string
  machine: string
  proxy: Extract<ProxyFrameState, { status: "error" }>
  onRetry: () => void
}) {
  if (code === "PORT_BLOCKED") {
    const href = host.startsWith("localhost") ? null : url
    return (
      <BrowserErrorCard
        message={t("browser.proxyBlocked", { host })}
        retryable={false}
        externalHref={href}
        onRetry={onRetry}
      />
    )
  }
  return (
    <div className={BROWSER_ERROR_CARD}>
      <p>
        {code === "PORT_UNSUPPORTED"
          ? t(kind === "behind" ? "browser.farBehind" : "browser.farSandbox", {
              host,
              machine,
            })
          : code === "MACHINE_UNREACHABLE"
            ? t("browser.farAway", { host, machine })
            : code === "SW_UNAVAILABLE"
              ? t("browser.proxyNeedsSw", { host })
              : code === "PREVIEW_ADDRESS"
                ? t("browser.previewAddress", { host })
                : t("browser.proxyFailed", { host, error })}
      </p>
      {code !== "PORT_UNSUPPORTED" && code !== "SW_UNAVAILABLE" && (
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
              onClick={() => props.onOpen(p.url)}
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
