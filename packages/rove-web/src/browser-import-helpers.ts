import type {
  DesktopBrowserImportSourceId,
  DesktopBrowserSource,
  DesktopChromeCookieErrorCode,
} from "./desktop-browser.ts"
import { t } from "./i18n/index.ts"

const LAST_IMPORT_STORAGE_KEY = "rove.desktop.lastCookieImport"

export interface LastCookieImportRecord {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly sourceName: string
  readonly profileId: string
  readonly profileName: string
  readonly imported: number
  readonly at: number
}

export function loadLastCookieImport(): LastCookieImportRecord | null {
  try {
    const raw = localStorage.getItem(LAST_IMPORT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LastCookieImportRecord>
    if (
      typeof parsed.sourceId !== "string" ||
      typeof parsed.sourceName !== "string" ||
      typeof parsed.profileId !== "string" ||
      typeof parsed.profileName !== "string" ||
      typeof parsed.imported !== "number" ||
      typeof parsed.at !== "number"
    ) {
      return null
    }
    return parsed as LastCookieImportRecord
  } catch {
    return null
  }
}

export function saveLastCookieImport(record: LastCookieImportRecord): void {
  try {
    localStorage.setItem(LAST_IMPORT_STORAGE_KEY, JSON.stringify(record))
  } catch {}
}

export function clearLastCookieImport(): void {
  try {
    localStorage.removeItem(LAST_IMPORT_STORAGE_KEY)
  } catch {}
}

export function formatBrowserImportError(code: DesktopChromeCookieErrorCode, fallback: string): string {
  switch (code) {
    case "UNSUPPORTED_PLATFORM":
      return t("browser.cookieErrUnsupported")
    case "CHROME_NOT_FOUND":
      return t("browser.cookieErrNotFound")
    case "SOURCE_NOT_FOUND":
      return t("browserImport.errSourceNotFound")
    case "PROFILE_NOT_FOUND":
      return t("browser.cookieErrProfileNotFound")
    case "INVALID_DOMAIN":
      return t("browser.cookieErrInvalidDomain")
    case "PERMISSION_DENIED":
      return t("browser.cookieErrPermission")
    case "NEEDS_FULL_DISK_ACCESS":
      return t("browserImport.errNeedsFda")
    case "KEYCHAIN_DENIED":
      return t("browser.cookieErrKeychainDenied")
    case "KEYCHAIN_NOT_FOUND":
      return t("browser.cookieErrKeychainNotFound")
    case "BROWSER_LOCKED":
      return t("browserImport.errBrowserLocked")
    case "APP_BOUND_UNSUPPORTED":
      return t("browserImport.errAppBound")
    case "READ_FAILED":
      return t("browserImport.errReadFailed")
    default:
      return t("browser.cookieErrFailed", { error: fallback || code })
  }
}

export function formatCookieDomainsPreview(domains: readonly string[], totalDomains?: number): string {
  if (domains.length === 0) return ""
  const shown = domains.slice(0, 4).join(", ")
  const total = Math.max(totalDomains ?? domains.length, domains.length)
  const more = total - Math.min(4, domains.length)
  return more > 0
    ? t("browserImport.savedSitesMore", { sites: shown, more })
    : t("browserImport.savedSitesSample", { sites: shown })
}

export function resolveInitialSource(
  sources: readonly DesktopBrowserSource[],
  preferred?: DesktopBrowserImportSourceId,
): DesktopBrowserSource | undefined {
  if (preferred) {
    const exact = sources.find((s) => s.id === preferred)
    if (exact) return exact
  }
  return sources.find((s) => s.status === "ready") ?? sources[0]
}
