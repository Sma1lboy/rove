import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { keepFocus } from "@ui-sdk/core"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { HINT } from "../ui/controls/text.ts"
import { BROWSER_PICK_LIST, BrowserPickerRow } from "../ui/pages/browser-picker-row.tsx"
import {
  type LastCookieImportItem,
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  formatSourcesList,
  loadLastCookieImport,
  resolveInitialSelection,
  saveLastCookieImport,
} from "./browser-import-helpers.ts"
import {
  BrowserImportDoneStep,
  BrowserImportFdaStep,
  BrowserImportProgressStep,
  type SourceOutcome,
} from "./browser-import-steps.tsx"
import { type DesktopBrowserImportSourceId, type DesktopBrowserSource, desktopBrowser } from "./desktop-browser.ts"

export {
  type LastCookieImportItem,
  type LastCookieImportRecord,
  clearLastCookieImport,
  formatBrowserImportError,
  formatCookieDomainsPreview,
  formatSourcesList,
  loadLastCookieImport,
  resolveInitialSelection,
  saveLastCookieImport,
}

type ImportScopeMode = "all" | "domains"

interface ImportSelectionItem {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly profileId?: string
}

type WizardStep =
  | { readonly kind: "configure" }
  | { readonly kind: "fda"; readonly stillDenied: boolean }
  | {
      readonly kind: "importing"
      readonly current: number
      readonly total: number
      readonly sourceId: DesktopBrowserImportSourceId
      readonly sourceName: string
    }
  | {
      readonly kind: "done"
      readonly imported: number
      readonly skipped: number
      readonly domains: readonly string[]
      readonly totalDomains: number
      readonly outcomes: readonly SourceOutcome[]
    }

interface BrowserImportWizardProps {
  readonly sources: readonly DesktopBrowserSource[]
  readonly initialSelection?: readonly ImportSelectionItem[]
  readonly initialDomain?: string
  readonly tabId?: string
  readonly onImported?: () => void
  readonly onClose?: () => void
}

function browserRowSubtitle(source: DesktopBrowserSource, selectedProfileId: string): string {
  if (source.status === "needs_full_disk_access") return t("browserImport.statusNeedsFda")
  if (source.status === "app_bound_unsupported") return t("browserImport.statusAppBound")
  const parts: string[] = []
  if (source.profiles.length > 1) {
    parts.push(t("browserImport.profileCount", { count: source.profiles.length }))
  } else {
    const profile = source.profiles.find((p) => p.id === selectedProfileId) ?? source.profiles[0]
    if (profile && profile.name !== source.name) parts.push(profile.name)
    if (typeof profile?.cookieCount === "number") {
      parts.push(t("browserImport.cookieCount", { count: profile.cookieCount }))
    }
  }
  if (source.running) parts.push(t("browserImport.statusRunning"))
  else if (parts.length === 0) parts.push(t("browserImport.statusReady"))
  return parts.join(" · ")
}

async function importSingleSource(
  bridge: NonNullable<ReturnType<typeof desktopBrowser>>,
  source: DesktopBrowserSource,
  profileId: string,
  profileName: string,
  trimmedDomains: string,
  tabId: string | undefined,
): Promise<{ outcome: SourceOutcome; domains: readonly string[]; totalDomains: number }> {
  try {
    const res = await bridge.importBrowserCookies!({
      sourceId: source.id,
      profileId,
      ...(trimmedDomains ? { domains: trimmedDomains } : {}),
      ...(tabId ? { tabId } : {}),
    })
    if (!res.ok) {
      return {
        outcome: {
          sourceId: source.id,
          sourceName: source.name,
          profileId,
          profileName,
          ok: false,
          imported: 0,
          skipped: 0,
          code: res.code,
          error: formatBrowserImportError(res.code, res.message),
        },
        domains: [],
        totalDomains: 0,
      }
    }
    return {
      outcome: {
        sourceId: source.id,
        sourceName: source.name,
        profileId,
        profileName,
        ok: true,
        imported: res.imported,
        skipped: res.skipped,
      },
      domains: res.domains,
      totalDomains: res.totalDomains ?? res.domains.length,
    }
  } catch (err) {
    return {
      outcome: {
        sourceId: source.id,
        sourceName: source.name,
        profileId,
        profileName,
        ok: false,
        imported: 0,
        skipped: 0,
        error: t("browser.cookieErrFailed", { error: err instanceof Error ? err.message : String(err) }),
      },
      domains: [],
      totalDomains: 0,
    }
  }
}

export function BrowserImportWizard({
  sources: initialSources,
  initialSelection,
  initialDomain = "",
  tabId,
  onImported,
  onClose,
}: BrowserImportWizardProps) {
  useLocale()
  const dismiss = onClose ?? closeDialog
  const open = useRef(true)
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement))
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
      if (opener instanceof HTMLElement) keepFocus(() => opener)
    }
  }, [opener])
  const [sources, setSources] = useState(initialSources)
  const initial = resolveInitialSelection(initialSources, initialSelection)
  const [selectedIds, setSelectedIds] = useState<readonly DesktopBrowserImportSourceId[]>(() => initial.selectedIds)
  const [profileBySource, setProfileBySource] = useState<Readonly<Record<string, string>>>(
    () => initial.profileBySource,
  )
  const [scope, setScope] = useState<ImportScopeMode>(initialDomain.trim() ? "domains" : "all")
  const [domainInput, setDomainInput] = useState(initialDomain)
  const [step, setStep] = useState<WizardStep>({ kind: "configure" })
  const [error, setError] = useState<string | null>(null)
  const [checkingFda, setCheckingFda] = useState(false)

  const readySources = sources.filter((s) => s.status === "ready")
  const selectedSet = new Set(selectedIds)
  const selectedSources = readySources.filter((s) => selectedSet.has(s.id))
  const allReadySelected = readySources.length > 0 && selectedSources.length === readySources.length

  const toggleSource = (id: DesktopBrowserImportSourceId) => {
    setError(null)
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const toggleAll = () => {
    setError(null)
    setSelectedIds(allReadySelected ? [] : readySources.map((s) => s.id))
  }

  const runBatchImport = async (targets: readonly DesktopBrowserSource[], prior: readonly SourceOutcome[] = []) => {
    const bridge = desktopBrowser()
    if (!bridge?.importBrowserCookies) {
      setError(t("browserImport.updateRequired"))
      return
    }
    if (targets.length === 0) {
      setError(t("browserImport.selectAtLeastOne"))
      return
    }
    const trimmedDomains = scope === "domains" ? domainInput.trim() : ""
    if (scope === "domains" && !trimmedDomains) {
      setError(t("browser.cookieErrInvalidDomain"))
      return
    }
    setError(null)

    const outcomes: SourceOutcome[] = [...prior]
    const allDomains = new Set<string>()
    let totalImported = prior.reduce((sum, item) => sum + item.imported, 0)
    let totalSkipped = prior.reduce((sum, item) => sum + item.skipped, 0)
    let maxTotalDomains = 0

    for (let i = 0; i < targets.length; i++) {
      const source = targets[i]!
      const profileId = profileBySource[source.id] ?? source.profiles[0]?.id ?? "Default"
      const profileName = source.profiles.find((p) => p.id === profileId)?.name ?? profileId
      setStep({
        kind: "importing",
        current: i + 1,
        total: targets.length,
        sourceId: source.id,
        sourceName: source.name,
      })
      const one = await importSingleSource(
        bridge,
        source,
        profileId,
        profileName,
        trimmedDomains,
        tabId && i === targets.length - 1 ? tabId : undefined,
      )
      outcomes.push(one.outcome)
      if (one.outcome.ok) {
        totalImported += one.outcome.imported
        totalSkipped += one.outcome.skipped
        for (const domain of one.domains) allDomains.add(domain)
        maxTotalDomains = Math.max(maxTotalDomains, one.totalDomains)
      }
    }

    const succeeded = outcomes.filter((o) => o.ok && o.imported > 0)
    const clean = outcomes.every((o) => o.ok) && totalImported > 0 && totalSkipped === 0
    if (succeeded.length > 0) {
      const items: LastCookieImportItem[] = succeeded.map((o) => ({
        sourceId: o.sourceId,
        sourceName: o.sourceName,
        profileId: o.profileId,
        profileName: o.profileName,
        imported: o.imported,
      }))
      saveLastCookieImport({ items, imported: totalImported, at: Date.now() })
      onImported?.()
      if (clean || !open.current)
        toast(
          t("browserImport.importedToast", {
            count: totalImported,
            sources: formatSourcesList(succeeded.map((o) => o.sourceName)),
          }),
          "info",
        )
    }
    if (!open.current) return
    if (clean) return dismiss()

    const domainList = [...allDomains].sort()
    setStep({
      kind: "done",
      imported: totalImported,
      skipped: totalSkipped,
      domains: domainList,
      totalDomains: Math.max(domainList.length, maxTotalDomains),
      outcomes,
    })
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
        setSelectedIds((prev) => (prev.includes("safari") ? prev : [...prev, "safari"]))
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
      <BrowserImportFdaStep
        stillDenied={step.stillDenied}
        checking={checkingFda}
        onBack={() => setStep({ kind: "configure" })}
        onRecheck={() => void recheckFda()}
        onClose={dismiss}
      />
    )
  }

  if (step.kind === "importing") {
    return (
      <BrowserImportProgressStep
        sourceId={step.sourceId}
        sourceName={step.sourceName}
        current={step.current}
        total={step.total}
        onClose={dismiss}
      />
    )
  }

  if (step.kind === "done") {
    return (
      <BrowserImportDoneStep
        imported={step.imported}
        skipped={step.skipped}
        domains={step.domains}
        totalDomains={step.totalDomains}
        outcomes={step.outcomes}
        onRetryFailed={(failedIds, succeeded) => {
          const retrySources = failedIds
            .map((id) => sources.find((s) => s.id === id))
            .filter((s): s is DesktopBrowserSource => Boolean(s))
          void runBatchImport(retrySources, succeeded)
        }}
        onClose={dismiss}
      />
    )
  }

  const scopePicks: readonly { readonly value: ImportScopeMode; readonly label: string }[] = [
    { value: "all", label: t("browserImport.scopeAll") },
    { value: "domains", label: t("browserImport.scopeDomains") },
  ]
  const anyChromiumSelected = selectedSources.some((s) => s.engine === "chromium")
  const anyRunningSelected = selectedSources.some((s) => s.running)
  const submitLabel =
    selectedSources.length > 1
      ? t("browserImport.submitMulti", { count: selectedSources.length })
      : t("browserImport.submit")

  return (
    <DialogShell title={t("browserImport.wizardTitle")} wide onClose={dismiss}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          void runBatchImport(selectedSources)
        }}
      >
        <div className={FIELD}>
          <div className="flex items-center justify-between gap-2">
            <span className={FIELD_LABEL}>{t("browserImport.selectBrowsersLabel")}</span>
            {readySources.length > 1 && (
              <Button variant="link" onClick={toggleAll}>
                {allReadySelected ? t("browserImport.clearSelection") : t("browserImport.selectAll")}
              </Button>
            )}
          </div>
          <div className={BROWSER_PICK_LIST}>
            {sources.map((source) => {
              const ready = source.status === "ready"
              const checked = ready && selectedSet.has(source.id)
              const activeProfileId = profileBySource[source.id] ?? source.profiles[0]?.id ?? "Default"
              const profilePicks = source.profiles.map((p) => ({
                value: p.id,
                label:
                  typeof p.cookieCount === "number"
                    ? `${p.name} · ${t("browserImport.cookieCount", { count: p.cookieCount })}`
                    : p.name,
              }))
              return (
                <BrowserPickerRow
                  key={source.id}
                  sourceId={source.id}
                  name={source.name}
                  subtitle={browserRowSubtitle(source, activeProfileId)}
                  checked={checked}
                  disabled={!ready}
                  onToggle={() => toggleSource(source.id)}
                  right={
                    source.status === "needs_full_disk_access" ? (
                      <Button size="sm" onClick={() => setStep({ kind: "fda", stillDenied: false })}>
                        {t("browserImport.authorize")}
                      </Button>
                    ) : ready && source.profiles.length > 1 ? (
                      <Select
                        label={`${source.name} ${t("browserImport.profileLabel")}`}
                        value={activeProfileId}
                        picks={profilePicks}
                        onPick={(nextId) => {
                          setProfileBySource((prev) => ({ ...prev, [source.id]: nextId }))
                          if (!selectedSet.has(source.id)) toggleSource(source.id)
                        }}
                      />
                    ) : undefined
                  }
                />
              )
            })}
          </div>
        </div>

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
        {anyChromiumSelected && <p className={HINT}>{t("browserImport.keychainNote")}</p>}
        {anyRunningSelected && <p className={HINT}>{t("browserImport.runningNote")}</p>}
        <ErrorLine>{error}</ErrorLine>

        <div className={ACTIONS}>
          <Button variant="link" onClick={dismiss}>
            {t("dialog.cancel")}
          </Button>
          <Button tone="primary" type="submit" disabled={selectedSources.length === 0}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export async function openBrowserImportWizard(opts?: {
  readonly initialSelection?: readonly ImportSelectionItem[]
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
      key={`${opts?.initialDomain ?? ""}:${Date.now()}`}
      sources={sources}
      initialSelection={opts?.initialSelection}
      initialDomain={opts?.initialDomain}
      tabId={opts?.tabId}
      onImported={opts?.onImported}
    />,
  )
  return true
}
