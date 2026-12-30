import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { HINT } from "../ui/controls/text.ts"
import { formatBrowserImportError, openBrowserImportWizard } from "./browser-import-wizard.tsx"
import {
  type DesktopChromeCookieErrorCode,
  type DesktopChromeProfile,
  desktopBrowser,
  hasDesktopBrowser,
} from "./desktop-browser.ts"

export function defaultCookieDomain(url: string): string {
  if (!url) return ""
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return ""
    return parsed.hostname
  } catch {
    return ""
  }
}

export function formatCookieImportError(code: DesktopChromeCookieErrorCode, fallback: string): string {
  return formatBrowserImportError(code, fallback)
}

function ChromeCookiesDialog({
  profiles,
  initialDomain,
  tabId,
}: {
  profiles: readonly DesktopChromeProfile[]
  initialDomain: string
  tabId: string | undefined
}) {
  useLocale()
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "Default")
  const [domain, setDomain] = useState(initialDomain)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const picks = profiles.map((p) => ({
    value: p.id,
    label: p.name === p.id ? p.name : `${p.name} (${p.id})`,
  }))

  const runImport = async () => {
    const bridge = desktopBrowser()
    if (!bridge?.importChromeCookies) {
      const msg = t("browser.cookieErrUnavailable")
      setError(msg)
      toast(msg, "error")
      return
    }
    const trimmed = domain.trim()
    if (!trimmed) {
      const msg = t("browser.cookieErrInvalidDomain")
      setError(msg)
      toast(msg, "error")
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await bridge.importChromeCookies({
        profileId,
        domains: trimmed,
        ...(tabId ? { tabId } : {}),
      })
      if (!result.ok) {
        const msg = formatCookieImportError(result.code, result.message)
        setError(msg)
        toast(msg, "error")
        return
      }
      closeDialog()
      if (result.imported > 0) {
        toast(
          t("browser.cookieImported", {
            count: result.imported,
            domains: result.domains.join(", "),
          }),
          "info",
        )
      } else {
        toast(t("browser.cookieNoneFound", { domain: trimmed }), "info")
      }
    } catch (err) {
      const msg = t("browser.cookieErrFailed", { error: err instanceof Error ? err.message : String(err) })
      setError(msg)
      toast(msg, "error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogShell title={t("browser.cookieImportTitle")}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          void runImport()
        }}
      >
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{t("browser.cookieProfile")}</span>
          <Select label={t("browser.cookieProfile")} value={profileId} picks={picks} onPick={setProfileId} />
        </div>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("browser.cookieDomain")}</span>
          <input
            className={INPUT}
            value={domain}
            placeholder={t("browser.cookieDomainPlaceholder")}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            // biome-ignore lint/a11y/noAutofocus: focus target domain input when opening cookie import dialog
            autoFocus={!initialDomain}
            onChange={(e) => setDomain(e.target.value)}
          />
        </label>
        <p className={HINT}>{t("browser.cookieImportHint")}</p>
        <ErrorLine>{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button variant="link" onClick={closeDialog} disabled={busy}>
            {t("dialog.cancel")}
          </Button>
          <Button tone="primary" type="submit" busy={busy}>
            {busy ? t("browser.cookieImporting") : t("browser.cookieImportSubmit")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export function CookieImportButton({ url, nativeId }: { url: string; nativeId: string | undefined }) {
  useLocale()
  const [loading, setLoading] = useState(false)
  if (!hasDesktopBrowser()) return null

  const open = async () => {
    const bridge = desktopBrowser()
    if (!bridge) {
      toast(t("browser.cookieErrUnavailable"), "error")
      return
    }
    setLoading(true)
    try {
      const openedMulti = await openBrowserImportWizard({
        initialDomain: defaultCookieDomain(url),
        tabId: nativeId,
      })
      if (openedMulti) return
      if (!bridge.listChromeProfiles || !bridge.importChromeCookies) {
        toast(t("browser.cookieErrUnavailable"), "error")
        return
      }
      const res = await bridge.listChromeProfiles()
      if (!res.ok) {
        toast(formatCookieImportError(res.code, res.message), "error")
        return
      }
      if (res.profiles.length === 0) {
        toast(t("browser.cookieErrNotFound"), "error")
        return
      }
      dialog.set(
        <ChromeCookiesDialog
          key={`${nativeId ?? "blank"}:${url}`}
          profiles={res.profiles}
          initialDomain={defaultCookieDomain(url)}
          tabId={nativeId}
        />,
      )
    } catch (err) {
      toast(t("browser.cookieErrFailed", { error: err instanceof Error ? err.message : String(err) }), "error")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button
      variant="icon"
      busy={loading}
      className={loading ? "opacity-50" : undefined}
      title={t("browserImport.toolbarLabel")}
      aria-label={t("browserImport.toolbarLabel")}
      onClick={() => void open()}
    >
      <Icon name="cookie" />
    </Button>
  )
}
