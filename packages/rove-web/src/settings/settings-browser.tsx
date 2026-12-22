import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import {
  BrowserImportWizard,
  type LastCookieImportItem,
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  formatSourcesList,
  loadLastCookieImport,
} from "../browser/browser-import-wizard.tsx"
import { type DesktopBrowserSource, desktopBrowser, hasDesktopBrowser } from "../browser/desktop-browser.ts"
import { t, useLocale } from "../i18n/index.ts"
import { toast } from "../ui.ts"
import { BrowserLogo } from "../ui/brand/browser-logo.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { SETTINGS_STATUS } from "../ui/pages/settings.ts"

interface CookieSummaryState {
  readonly count: number
  readonly totalDomains: number
  readonly domains: readonly string[]
}

interface WizardSession {
  readonly initialSelection?: readonly Pick<LastCookieImportItem, "sourceId" | "profileId">[]
  readonly seq: number
}

function ClearCookiesDialog({
  onConfirm,
  onClose,
}: {
  readonly onConfirm: () => Promise<void>
  readonly onClose: () => void
}) {
  useLocale()
  const [busy, setBusy] = useState(false)
  return (
    <DialogShell title={t("browserImport.clearConfirmTitle")} onClose={onClose}>
      <div className={DIALOG_BODY}>
        <p className="text-body text-ink">{t("browserImport.clearConfirmBody")}</p>
        <div className={ACTIONS}>
          <Button variant="link" onClick={onClose} disabled={busy}>
            {t("dialog.cancel")}
          </Button>
          <Button
            tone="danger"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void onConfirm().finally(() => {
                setBusy(false)
                onClose()
              })
            }}
          >
            {busy ? t("browserImport.clearing") : t("browserImport.clearConfirmAction")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function BrowserSettingsSection() {
  useLocale()
  const [sources, setSources] = useState<readonly DesktopBrowserSource[] | null>(null)
  const [summary, setSummary] = useState<CookieSummaryState | null>(null)
  const [lastImport, setLastImport] = useState<LastCookieImportRecord | null>(() => loadLastCookieImport())
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [wizard, setWizard] = useState<WizardSession | null>(null)
  const [clearingDialog, setClearingDialog] = useState(false)

  const bridge = desktopBrowser()
  const supportsMulti = Boolean(bridge?.listBrowserSources && bridge?.importBrowserCookies)
  const nestedOpen = wizard !== null || clearingDialog

  useEffect(() => {
    if (!nestedOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      setWizard(null)
      setClearingDialog(false)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [nestedOpen])

  const refresh = useCallback(async () => {
    const current = desktopBrowser()
    if (!current?.listBrowserSources) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError(null)
    try {
      const [srcRes, sumRes] = await Promise.all([
        current.listBrowserSources({ includeCounts: true }),
        current.getCookieSummary ? current.getCookieSummary() : Promise.resolve(null),
      ])
      if (srcRes.ok) setSources(srcRes.sources)
      else setLoadError(formatBrowserImportError(srcRes.code, srcRes.message))
      if (sumRes?.ok) {
        setSummary({ count: sumRes.count, totalDomains: sumRes.totalDomains, domains: sumRes.domains })
      }
      setLastImport(loadLastCookieImport())
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!hasDesktopBrowser()) {
    return <p className={SETTINGS_STATUS}>{t("browserImport.desktopOnly")}</p>
  }

  if (!supportsMulti) {
    return <p className={SETTINGS_STATUS}>{t("browserImport.updateRequired")}</p>
  }

  const openWizard = (initialSelection?: readonly Pick<LastCookieImportItem, "sourceId" | "profileId">[]) => {
    if (!sources || sources.length === 0) return
    setWizard({ initialSelection, seq: Date.now() })
  }

  const clearAllCookies = async () => {
    const current = desktopBrowser()
    if (!current?.clearBrowserCookies) return
    const res = await current.clearBrowserCookies()
    if (!res.ok) {
      toast(t("browserImport.clearFailed", { error: res.message }), "error")
      return
    }
    clearLastCookieImport()
    setLastImport(null)
    if (res.cleared > 0) {
      toast(t("browserImport.clearedToast", { count: res.cleared }), "info")
    } else {
      toast(t("browserImport.clearedToastEmpty"), "info")
    }
    await refresh()
  }

  const savedValue =
    summary === null ? (
      loading ? (
        <Pending rows={1} row="h-5" className="w-48" />
      ) : (
        <ErrorLine as="span">{t("settings.loadFailed", { error: loadError ?? "" })}</ErrorLine>
      )
    ) : summary.count > 0 ? (
      t("browserImport.savedCount", { count: summary.count, domains: summary.totalDomains })
    ) : (
      t("browserImport.savedNone")
    )
  const savedSample =
    summary && summary.domains.length > 0
      ? formatCookieDomainsPreview(summary.domains, summary.totalDomains)
      : undefined

  const detectedHint =
    loading && sources === null ? (
      <Pending rows={1} row="h-5" className="w-48" />
    ) : loadError ? (
      <ErrorLine as="span">{t("settings.loadFailed", { error: loadError })}</ErrorLine>
    ) : !sources || sources.length === 0 ? (
      t("browserImport.noBrowsers")
    ) : (
      t("browserImport.detectedSummary", { count: sources.length })
    )

  const detectedLogos =
    sources && sources.length > 0 ? (
      <span className="mt-1 flex flex-wrap items-center gap-2">
        {sources.map((source) => (
          <span
            key={source.id}
            className="inline-flex items-center gap-1.5 text-meta text-muted-foreground"
            title={source.name}
          >
            <BrowserLogo id={source.id} size="sm" />
            <span>{source.name}</span>
          </span>
        ))}
      </span>
    ) : undefined

  return (
    <>
      <Group
        settingId="browser.import"
        title={t("browserImport.groupSources")}
        hint={t("browserImport.groupSourcesHint")}
      >
        <Row label={t("browserImport.importRowLabel")} hint={detectedHint} sample={detectedLogos}>
          {loadError ? (
            <Button onClick={() => void refresh()}>{t("settings.retry")}</Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button variant="link" onClick={() => void refresh()} disabled={loading}>
                {t("browserImport.refresh")}
              </Button>
              <Button
                tone="primary"
                disabled={loading || !sources || sources.length === 0}
                onClick={() => openWizard()}
              >
                {t("browserImport.importAction")}
              </Button>
            </div>
          )}
        </Row>
        {lastImport && (
          <Row
            settingId="browser.reimport"
            label={t("browserImport.reimportLabel")}
            hint={t("browserImport.reimportHint", {
              sources: formatSourcesList(lastImport.items.map((item) => item.sourceName)),
              count: lastImport.imported,
            })}
          >
            <Button
              disabled={loading || !sources || sources.length === 0}
              onClick={() => openWizard(lastImport.items.map(({ sourceId, profileId }) => ({ sourceId, profileId })))}
            >
              {t("browserImport.reimportAction")}
            </Button>
          </Row>
        )}
      </Group>

      <Group settingId="browser.data" title={t("browserImport.groupData")} hint={t("browserImport.groupDataHint")}>
        <Row
          settingId="browser.savedCookies"
          label={t("browserImport.savedLabel")}
          hint={savedValue}
          sample={savedSample}
        />
        <Row settingId="browser.clearCookies" label={t("browserImport.clearLabel")} hint={t("browserImport.clearHint")}>
          <Button
            tone="dangerQuiet"
            disabled={!bridge?.clearBrowserCookies || (summary !== null && summary.count === 0)}
            onClick={() => setClearingDialog(true)}
          >
            {t("browserImport.clearButton")}
          </Button>
        </Row>
      </Group>

      {wizard &&
        sources &&
        sources.length > 0 &&
        createPortal(
          <BrowserImportWizard
            key={`settings:${wizard.seq}`}
            sources={sources}
            initialSelection={wizard.initialSelection}
            onImported={() => void refresh()}
            onClose={() => setWizard(null)}
          />,
          document.body,
        )}

      {clearingDialog &&
        createPortal(
          <ClearCookiesDialog onConfirm={clearAllCookies} onClose={() => setClearingDialog(false)} />,
          document.body,
        )}
    </>
  )
}
