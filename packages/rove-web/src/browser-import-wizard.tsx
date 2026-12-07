import { IconAlertTriangle, IconCheck, IconLock, IconShieldLock } from "@tabler/icons-react"
import { useState } from "react"
import {
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  loadLastCookieImport,
  resolveInitialSource,
  saveLastCookieImport,
} from "./browser-import-helpers.ts"
import { type DesktopBrowserImportSourceId, type DesktopBrowserSource, desktopBrowser } from "./desktop-browser.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Segmented } from "./ui/segmented.tsx"
import { Select } from "./ui/select.tsx"
import { ACTIONS, HINT, INPUT } from "./ui/text.ts"

export {
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  loadLastCookieImport,
  resolveInitialSource,
  saveLastCookieImport,
}

type ImportScopeMode = "all" | "domains"

type WizardStep =
  | { readonly kind: "configure" }
  | { readonly kind: "fda"; readonly stillDenied: boolean }
  | { readonly kind: "locked" }
  | { readonly kind: "importing" }
  | {
      readonly kind: "done"
      readonly imported: number
      readonly skipped: number
      readonly domains: readonly string[]
      readonly totalDomains: number
    }

interface BrowserImportWizardProps {
  readonly sources: readonly DesktopBrowserSource[]
  readonly initialSourceId?: DesktopBrowserImportSourceId
  readonly initialProfileId?: string
  readonly initialDomain?: string
  readonly tabId?: string
  readonly onImported?: () => void
  readonly onClose?: () => void
}

function sourceStatusSuffix(source: DesktopBrowserSource): string {
  if (source.status === "needs_full_disk_access") return ` · ${t("browserImport.statusNeedsFda")}`
  if (source.status === "app_bound_unsupported") return ` · ${t("browserImport.statusAppBound")}`
  return ""
}

export function BrowserImportWizard({
  sources: initialSources,
  initialSourceId,
  initialProfileId,
  initialDomain = "",
  tabId,
  onImported,
  onClose,
}: BrowserImportWizardProps) {
  useLocale()
  const dismiss = onClose ?? closeDialog
  const [sources, setSources] = useState(initialSources)
  const initialSource = resolveInitialSource(initialSources, initialSourceId)
  const [sourceId, setSourceId] = useState<DesktopBrowserImportSourceId>(initialSource?.id ?? "chrome")
  const [profileId, setProfileId] = useState(
    () =>
      initialSource?.profiles.find((p) => p.id === initialProfileId)?.id ?? initialSource?.profiles[0]?.id ?? "Default",
  )
  const [scope, setScope] = useState<ImportScopeMode>(initialDomain.trim() ? "domains" : "all")
  const [domainInput, setDomainInput] = useState(initialDomain)
  const [step, setStep] = useState<WizardStep>(() =>
    initialSource?.status === "needs_full_disk_access" ? { kind: "fda", stillDenied: false } : { kind: "configure" },
  )
  const [error, setError] = useState<string | null>(null)
  const [checkingFda, setCheckingFda] = useState(false)

  const currentSource = sources.find((s) => s.id === sourceId) ?? sources[0]
  const currentProfile = currentSource?.profiles.find((p) => p.id === profileId) ?? currentSource?.profiles[0]

  const onSelectSource = (nextId: DesktopBrowserImportSourceId) => {
    const next = sources.find((s) => s.id === nextId)
    setSourceId(nextId)
    setProfileId(next?.profiles[0]?.id ?? "Default")
    setError(null)
    if (next?.status === "needs_full_disk_access") {
      setStep({ kind: "fda", stillDenied: false })
    }
  }

  const executeImport = async () => {
    const bridge = desktopBrowser()
    if (!bridge?.importBrowserCookies || !currentSource || !currentProfile) {
      setError(t("browserImport.updateRequired"))
      return
    }
    if (currentSource.status === "needs_full_disk_access") {
      setStep({ kind: "fda", stillDenied: false })
      return
    }
    if (currentSource.status === "app_bound_unsupported") {
      setError(t("browserImport.errAppBound"))
      return
    }
    const trimmedDomains = scope === "domains" ? domainInput.trim() : ""
    if (scope === "domains" && !trimmedDomains) {
      setError(t("browser.cookieErrInvalidDomain"))
      return
    }
    setError(null)
    setStep({ kind: "importing" })
    try {
      const res = await bridge.importBrowserCookies({
        sourceId: currentSource.id,
        profileId: currentProfile.id,
        ...(trimmedDomains ? { domains: trimmedDomains } : {}),
        ...(tabId ? { tabId } : {}),
      })
      if (!res.ok) {
        if (res.code === "NEEDS_FULL_DISK_ACCESS") {
          setStep({ kind: "fda", stillDenied: true })
          return
        }
        if (res.code === "BROWSER_LOCKED") {
          setStep({ kind: "locked" })
          return
        }
        const msg = formatBrowserImportError(res.code, res.message)
        setError(msg)
        setStep({ kind: "configure" })
        toast(msg, "error")
        return
      }
      if (res.imported > 0) {
        saveLastCookieImport({
          sourceId: currentSource.id,
          sourceName: currentSource.name,
          profileId: currentProfile.id,
          profileName: currentProfile.name,
          imported: res.imported,
          at: Date.now(),
        })
        toast(t("browserImport.importedToast", { count: res.imported, source: currentSource.name }), "info")
        onImported?.()
      }
      setStep({
        kind: "done",
        imported: res.imported,
        skipped: res.skipped,
        domains: res.domains,
        totalDomains: res.totalDomains ?? res.domains.length,
      })
    } catch (err) {
      const msg = t("browser.cookieErrFailed", { error: err instanceof Error ? err.message : String(err) })
      setError(msg)
      setStep({ kind: "configure" })
      toast(msg, "error")
    }
  }

  const recheckFda = async () => {
    const bridge = desktopBrowser()
    if (!bridge) return
    setCheckingFda(true)
    try {
      const granted = (await bridge.checkFullDiskAccess?.()) === true
      const refreshed = await bridge.listBrowserSources?.({ includeCounts: true })
      if (refreshed?.ok) setSources(refreshed.sources)
      if (granted) {
        setStep({ kind: "configure" })
      } else {
        setStep({ kind: "fda", stillDenied: true })
      }
    } finally {
      setCheckingFda(false)
    }
  }

  if (step.kind === "fda") {
    return (
      <DialogShell title={t("browserImport.fdaTitle")} onClose={dismiss}>
        <div className={DIALOG_BODY}>
          <div className="flex items-start gap-2.5 text-muted">
            <IconShieldLock className="mt-0.5 size-5 flex-none text-accent" aria-hidden="true" />
            <p className="text-body text-ink">{t("browserImport.fdaBody")}</p>
          </div>
          {step.stillDenied && <p className="text-meta text-error">{t("browserImport.fdaStillDenied")}</p>}
          <div className={ACTIONS}>
            <Button
              variant="link"
              onClick={() =>
                initialSource?.status === "needs_full_disk_access" ? dismiss() : setStep({ kind: "configure" })
              }
              disabled={checkingFda}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              variant="action"
              onClick={() => void desktopBrowser()?.openFullDiskAccessSettings?.()}
              disabled={checkingFda}
            >
              {t("browserImport.fdaOpenSettings")}
            </Button>
            <Button variant="filled" onClick={() => void recheckFda()} disabled={checkingFda}>
              {t("browserImport.fdaRecheck")}
            </Button>
          </div>
        </div>
      </DialogShell>
    )
  }

  if (step.kind === "locked") {
    const browserName = currentSource?.name ?? "Browser"
    return (
      <DialogShell title={t("browserImport.lockedTitle", { browser: browserName })} onClose={dismiss}>
        <div className={DIALOG_BODY}>
          <div className="flex items-start gap-2.5">
            <IconLock className="mt-0.5 size-5 flex-none text-error" aria-hidden="true" />
            <p className="text-body text-ink">{t("browserImport.lockedBody", { browser: browserName })}</p>
          </div>
          <div className={ACTIONS}>
            <Button variant="link" onClick={() => setStep({ kind: "configure" })}>
              {t("dialog.cancel")}
            </Button>
            <Button variant="filled" onClick={() => void executeImport()}>
              {t("browserImport.lockedRetry")}
            </Button>
          </div>
        </div>
      </DialogShell>
    )
  }

  if (step.kind === "importing") {
    return (
      <DialogShell title={t("browserImport.importingTitle")} onClose={dismiss}>
        <div className={DIALOG_BODY}>
          <p className={HINT}>{t("browserImport.importingHint")}</p>
        </div>
      </DialogShell>
    )
  }

  if (step.kind === "done") {
    const sourceName = currentSource?.name ?? ""
    const profileName = currentProfile?.name ?? ""
    const preview = formatCookieDomainsPreview(step.domains, step.totalDomains)
    const title =
      step.imported > 0 ? t("browserImport.doneTitle", { count: step.imported }) : t("browserImport.doneTitleNone")
    return (
      <DialogShell title={title} onClose={dismiss}>
        <div className={DIALOG_BODY}>
          <div className="flex items-start gap-2.5">
            {step.imported > 0 ? (
              <IconCheck className="mt-0.5 size-5 flex-none text-accent" aria-hidden="true" />
            ) : (
              <IconAlertTriangle className="mt-0.5 size-5 flex-none text-muted" aria-hidden="true" />
            )}
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-body text-ink">
                {step.imported > 0
                  ? t("browserImport.doneSummary", {
                      count: step.totalDomains,
                      source: sourceName,
                      profile: profileName,
                      domains: step.totalDomains,
                    })
                  : t("browserImport.doneNoneDetail", { source: sourceName, profile: profileName })}
              </p>
              {preview && <p className={HINT}>{preview}</p>}
              {step.skipped > 0 && <p className={HINT}>{t("browserImport.doneSkipped", { count: step.skipped })}</p>}
            </div>
          </div>
          <p className={HINT}>{t("browserImport.oneTimeNote")}</p>
          <div className={ACTIONS}>
            <Button variant="filled" onClick={dismiss}>
              {t("browserImport.doneButton")}
            </Button>
          </div>
        </div>
      </DialogShell>
    )
  }

  const sourcePicks = sources.map((s) => ({
    value: s.id,
    label: `${s.name}${sourceStatusSuffix(s)}`,
  }))
  const profilePicks = (currentSource?.profiles ?? []).map((p) => {
    const base = p.name === p.id ? p.name : `${p.name} (${p.id})`
    return {
      value: p.id,
      label:
        typeof p.cookieCount === "number"
          ? `${base} · ${t("browserImport.cookieCount", { count: p.cookieCount })}`
          : base,
    }
  })
  const scopePicks: readonly { readonly value: ImportScopeMode; readonly label: string }[] = [
    { value: "all", label: t("browserImport.scopeAll") },
    { value: "domains", label: t("browserImport.scopeDomains") },
  ]
  const blocked = currentSource?.status === "app_bound_unsupported"

  return (
    <DialogShell title={t("browserImport.wizardTitle")} onClose={dismiss}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          void executeImport()
        }}
      >
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{t("browserImport.sourceLabel")}</span>
          <Select
            label={t("browserImport.sourceLabel")}
            value={currentSource?.id ?? sourceId}
            picks={sourcePicks}
            onPick={onSelectSource}
          />
        </div>
        {profilePicks.length > 0 && (
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{t("browserImport.profileLabel")}</span>
            <Select
              label={t("browserImport.profileLabel")}
              value={currentProfile?.id ?? profileId}
              picks={profilePicks}
              onPick={setProfileId}
            />
          </div>
        )}
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{t("browserImport.scopeLabel")}</span>
          <Segmented
            label={t("browserImport.scopeLabel")}
            value={scope}
            picks={scopePicks}
            onPick={(next) => {
              setScope(next)
              setError(null)
            }}
          />
        </div>
        {scope === "domains" && (
          <label className={FIELD}>
            <span className={FIELD_LABEL}>{t("browserImport.domainLabel")}</span>
            <input
              className={INPUT}
              value={domainInput}
              placeholder={t("browserImport.domainPlaceholder")}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              // biome-ignore lint/a11y/noAutofocus: focus domain filter input when specific-domains scope is active
              autoFocus={!initialDomain}
              onChange={(e) => setDomainInput(e.target.value)}
            />
          </label>
        )}
        <p className={HINT}>{t("browserImport.oneTimeNote")}</p>
        {currentSource?.engine === "chromium" && <p className={HINT}>{t("browserImport.keychainNote")}</p>}
        {currentSource?.running && (
          <p className={HINT}>{t("browserImport.runningNote", { browser: currentSource.name })}</p>
        )}
        {blocked && <p className="text-meta text-error">{t("browserImport.errAppBound")}</p>}
        {error && !blocked && <p className="text-meta text-error">{error}</p>}
        <div className={ACTIONS}>
          <Button variant="link" onClick={dismiss}>
            {t("dialog.cancel")}
          </Button>
          <Button variant="filled" type="submit" disabled={blocked || !currentProfile}>
            {t("browserImport.submit")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export async function openBrowserImportWizard(opts?: {
  readonly initialSourceId?: DesktopBrowserImportSourceId
  readonly initialProfileId?: string
  readonly initialDomain?: string
  readonly tabId?: string
  readonly sources?: readonly DesktopBrowserSource[]
  readonly onImported?: () => void
}): Promise<boolean> {
  const bridge = desktopBrowser()
  if (!bridge?.listBrowserSources || !bridge.importBrowserCookies) return false
  let sources = opts?.sources
  if (!sources) {
    const res = await bridge.listBrowserSources({ includeCounts: true })
    if (!res.ok) {
      toast(formatBrowserImportError(res.code, res.message), "error")
      return true
    }
    sources = res.sources
  }
  if (sources.length === 0) {
    toast(t("browserImport.noBrowsers"), "info")
    return true
  }
  dialog.set(
    <BrowserImportWizard
      key={`${opts?.initialSourceId ?? "auto"}:${opts?.initialProfileId ?? ""}:${opts?.initialDomain ?? ""}:${Date.now()}`}
      sources={sources}
      initialSourceId={opts?.initialSourceId}
      initialProfileId={opts?.initialProfileId}
      initialDomain={opts?.initialDomain}
      tabId={opts?.tabId}
      onImported={opts?.onImported}
    />,
  )
  return true
}
