import { IconCookie } from "@tabler/icons-react"
import { useState } from "react"
import {
  type DesktopChromeCookieErrorCode,
  type DesktopChromeProfile,
  desktopBrowser,
  hasDesktopBrowser,
} from "./desktop-browser.ts"
import { DialogShell } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { Select } from "./ui/select.tsx"
import { ACTIONS, HINT, INPUT } from "./ui/text.ts"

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
  switch (code) {
    case "UNSUPPORTED_PLATFORM":
      return t("browser.cookieErrUnsupported")
    case "CHROME_NOT_FOUND":
      return t("browser.cookieErrNotFound")
    case "PROFILE_NOT_FOUND":
      return t("browser.cookieErrProfileNotFound")
    case "INVALID_DOMAIN":
      return t("browser.cookieErrInvalidDomain")
    case "PERMISSION_DENIED":
      return t("browser.cookieErrPermission")
    case "KEYCHAIN_DENIED":
      return t("browser.cookieErrKeychainDenied")
    case "KEYCHAIN_NOT_FOUND":
      return t("browser.cookieErrKeychainNotFound")
    default:
      return t("browser.cookieErrFailed", { error: fallback || code })
  }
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
        {error && <p className="text-error">{error}</p>}
        <div className={ACTIONS}>
          <Button variant="link" onClick={closeDialog} disabled={busy}>
            {t("dialog.cancel")}
          </Button>
          <Button variant="filled" type="submit" disabled={busy}>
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
    if (!bridge?.listChromeProfiles || !bridge.importChromeCookies) {
      toast(t("browser.cookieErrUnavailable"), "error")
      return
    }
    setLoading(true)
    try {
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
      disabled={loading}
      title={t("browser.cookieImport")}
      aria-label={t("browser.cookieImport")}
      onClick={() => void open()}
    >
      <IconCookie aria-hidden="true" />
    </Button>
  )
}
