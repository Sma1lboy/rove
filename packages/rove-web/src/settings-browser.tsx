import { useCallback, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import {
  BrowserImportWizard,
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  loadLastCookieImport,
} from "./browser-import-wizard.tsx"
import {
  type DesktopBrowserImportSourceId,
  type DesktopBrowserSource,
  desktopBrowser,
  hasDesktopBrowser,
} from "./desktop-browser.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { Group, Row } from "./settings-rows.tsx"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { SETTINGS_STATUS } from "./ui/settings.ts"
import { ACTIONS } from "./ui/text.ts"

interface CookieSummaryState {
  readonly count: number
  readonly totalDomains: number
  readonly domains: readonly string[]
}

interface WizardTarget {
  readonly sourceId?: DesktopBrowserImportSourceId
  readonly profileId?: string
  readonly seq: number
}

function sourceSubtitle(source: DesktopBrowserSource): string {
  const parts: string[] = [t("browserImport.profileCount", { count: source.profiles.length })]
  if (source.status === "needs_full_disk_access") parts.push(t("browserImport.statusNeedsFda"))
  else if (source.status === "app_bound_unsupported") parts.push(t("browserImport.statusAppBound"))
  else if (source.running) parts.push(t("browserImport.statusRunning"))
  else parts.push(t("browserImport.statusReady"))
  return parts.join(" · ")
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
            variant="danger"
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
  const [wizard, setWizard] = useState<WizardTarget | null>(null)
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

  const handleImport = (source?: DesktopBrowserSource, profileId?: string) => {
    if (!sources || sources.length === 0) return
    setWizard({ sourceId: source?.id, profileId, seq: Date.now() })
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
    summary === null
      ? t("preview.loading")
      : summary.count > 0
        ? t("browserImport.savedCount", { count: summary.count, domains: summary.totalDomains })
        : t("browserImport.savedNone")
  const savedSample =
    summary && summary.domains.length > 0
      ? formatCookieDomainsPreview(summary.domains, summary.totalDomains)
      : undefined

  return (
    <>
      <Group
        settingId="browser.import"
        title={t("browserImport.groupSources")}
        hint={t("browserImport.groupSourcesHint")}
      >
        {lastImport && (
          <Row
            settingId="browser.reimport"
            label={t("browserImport.reimportLabel")}
            hint={t("browserImport.reimportHint", {
              source: lastImport.sourceName,
              profile: lastImport.profileName,
              count: lastImport.imported,
            })}
          >
            <Button
              variant="action"
              disabled={loading}
              onClick={() => {
                const match = sources?.find((s) => s.id === lastImport.sourceId)
                handleImport(match, lastImport.profileId)
              }}
            >
              {t("browserImport.reimportAction")}
            </Button>
          </Row>
        )}
        {loading && sources === null ? (
          <Row label={t("browserImport.detecting")} />
        ) : loadError ? (
          <Row label={t("settings.loadFailed", { error: loadError })}>
            <Button variant="action" onClick={() => void refresh()}>
              {t("settings.retry")}
            </Button>
          </Row>
        ) : !sources || sources.length === 0 ? (
          <Row label={t("browserImport.noBrowsers")}>
            <Button variant="action" onClick={() => void refresh()} disabled={loading}>
              {t("browserImport.refresh")}
            </Button>
          </Row>
        ) : (
          <>
            {sources.map((source) => (
              <Row key={source.id} label={source.name} hint={sourceSubtitle(source)}>
                <Button
                  variant="action"
                  disabled={source.status === "app_bound_unsupported"}
                  onClick={() => handleImport(source)}
                >
                  {t("browserImport.importAction")}
                </Button>
              </Row>
            ))}
            <Row label="">
              <Button variant="link" onClick={() => void refresh()} disabled={loading}>
                {t("browserImport.refresh")}
              </Button>
            </Row>
          </>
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
            variant="actionDanger"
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
            key={`${wizard.sourceId ?? "auto"}:${wizard.profileId ?? ""}:${wizard.seq}`}
            sources={sources}
            initialSourceId={wizard.sourceId}
            initialProfileId={wizard.profileId}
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
