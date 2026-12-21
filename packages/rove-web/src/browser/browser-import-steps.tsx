import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { BrowserLogo } from "../ui/brand/browser-logo.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { HINT } from "../ui/controls/text.ts"
import { BROWSER_PICK_LIST } from "../ui/pages/browser-picker-row.tsx"
import { formatCookieDomainsPreview } from "./browser-import-helpers.ts"
import {
  type DesktopBrowserImportSourceId,
  type DesktopChromeCookieErrorCode,
  desktopBrowser,
} from "./desktop-browser.ts"

export interface SourceOutcome {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly sourceName: string
  readonly profileId: string
  readonly profileName: string
  readonly ok: boolean
  readonly imported: number
  readonly skipped: number
  readonly error?: string
  readonly code?: DesktopChromeCookieErrorCode
}

export function BrowserImportFdaStep({
  stillDenied,
  checking,
  onBack,
  onRecheck,
  onClose,
}: {
  readonly stillDenied: boolean
  readonly checking: boolean
  readonly onBack: () => void
  readonly onRecheck: () => void
  readonly onClose: () => void
}) {
  useLocale()
  return (
    <DialogShell title={t("browserImport.fdaTitle")} onClose={onClose}>
      <div className={DIALOG_BODY}>
        <div className="flex items-start gap-2.5 text-muted-foreground">
          <Icon name="shield-lock" size="lg" className="mt-0.5 text-primary" />
          <p className="text-body text-ink">{t("browserImport.fdaBody")}</p>
        </div>
        {stillDenied && <ErrorLine className="text-meta">{t("browserImport.fdaStillDenied")}</ErrorLine>}
        <div className={ACTIONS}>
          <Button variant="link" onClick={onBack} disabled={checking}>
            {t("dialog.cancel")}
          </Button>
          <Button onClick={() => void desktopBrowser()?.openFullDiskAccessSettings?.()} disabled={checking}>
            {t("browserImport.fdaOpenSettings")}
          </Button>
          <Button tone="primary" onClick={onRecheck} disabled={checking}>
            {t("browserImport.fdaRecheck")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function BrowserImportProgressStep({
  sourceId,
  sourceName,
  current,
  total,
  onClose,
}: {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly sourceName: string
  readonly current: number
  readonly total: number
  readonly onClose: () => void
}) {
  useLocale()
  return (
    <DialogShell title={t("browserImport.importingTitle")} onClose={onClose}>
      <div className={DIALOG_BODY}>
        <div className="flex items-center gap-2.5">
          <BrowserLogo id={sourceId} size="md" />
          <p className="text-body text-ink">
            {t("browserImport.importingProgress", { browser: sourceName, current, total })}
          </p>
        </div>
        <p className={HINT}>{t("browserImport.importingHint")}</p>
      </div>
    </DialogShell>
  )
}

export function BrowserImportDoneStep({
  imported,
  skipped,
  domains,
  totalDomains,
  outcomes,
  onRetryFailed,
  onClose,
}: {
  readonly imported: number
  readonly skipped: number
  readonly domains: readonly string[]
  readonly totalDomains: number
  readonly outcomes: readonly SourceOutcome[]
  readonly onRetryFailed: (
    failedIds: readonly DesktopBrowserImportSourceId[],
    succeeded: readonly SourceOutcome[],
  ) => void
  readonly onClose: () => void
}) {
  useLocale()
  const failed = outcomes.filter((o) => !o.ok)
  const succeeded = outcomes.filter((o) => o.ok)
  const preview = formatCookieDomainsPreview(domains, totalDomains)
  const title =
    imported > 0
      ? failed.length > 0
        ? t("browserImport.doneTitlePartial", { count: imported })
        : t("browserImport.doneTitle", { count: imported })
      : t("browserImport.doneTitleNone")

  return (
    <DialogShell title={title} wide onClose={onClose}>
      <div className={DIALOG_BODY}>
        <div className={BROWSER_PICK_LIST}>
          {outcomes.map((item) => (
            <div key={item.sourceId} className="flex items-start justify-between gap-3 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <BrowserLogo id={item.sourceId} size="md" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-sans text-body font-medium text-ink">{item.sourceName}</span>
                  {item.ok ? (
                    <span className="truncate font-sans text-meta text-muted-foreground">{item.profileName}</span>
                  ) : (
                    <span className="font-sans text-meta text-error">{item.error}</span>
                  )}
                </div>
              </div>
              <div className="flex flex-none items-center gap-1.5 font-sans text-meta">
                {item.ok ? (
                  <>
                    <Icon name="check" size="md" className="text-primary" />
                    <span className="text-ink">
                      {item.imported > 0
                        ? t("browserImport.doneItemImported", { count: item.imported })
                        : t("browserImport.doneItemNone")}
                    </span>
                  </>
                ) : (
                  <Icon name="alert-triangle" size="md" className="text-error" />
                )}
              </div>
            </div>
          ))}
        </div>
        {totalDomains > 0 && (
          <p className={HINT}>
            {t("browserImport.doneSummary", { count: totalDomains, domains: totalDomains })}
            {preview ? ` ${preview}` : ""}
          </p>
        )}
        {skipped > 0 && <p className={HINT}>{t("browserImport.doneSkipped", { count: skipped })}</p>}
        <p className={HINT}>{t("browserImport.oneTimeNote")}</p>
        <div className={ACTIONS}>
          {failed.length > 0 && (
            <Button
              onClick={() =>
                onRetryFailed(
                  failed.map((f) => f.sourceId),
                  succeeded,
                )
              }
            >
              {t("browserImport.doneRetryFailed")}
            </Button>
          )}
          <Button tone="primary" onClick={onClose}>
            {t("browserImport.doneButton")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}
