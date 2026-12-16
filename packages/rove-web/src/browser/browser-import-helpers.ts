import { t } from "../i18n/index.ts"
import type {
  DesktopBrowserImportSourceId,
  DesktopBrowserSource,
  DesktopChromeCookieErrorCode,
} from "./desktop-browser.ts"

const LAST_IMPORT_STORAGE_KEY = "rove.desktop.lastCookieImport"

export interface LastCookieImportItem {
  readonly sourceId: DesktopBrowserImportSourceId
  readonly sourceName: string
  readonly profileId: string
  readonly profileName: string
  readonly imported: number
}

export interface LastCookieImportRecord {
  readonly items: readonly LastCookieImportItem[]
  readonly imported: number
  readonly at: number
}

function isValidItem(raw: unknown): raw is LastCookieImportItem {
  if (!raw || typeof raw !== "object") return false
  const item = raw as Partial<LastCookieImportItem>
  return (
    typeof item.sourceId === "string" &&
    typeof item.sourceName === "string" &&
    typeof item.profileId === "string" &&
    typeof item.profileName === "string" &&
    typeof item.imported === "number"
  )
}

export function loadLastCookieImport(): LastCookieImportRecord | null {
  try {
    const raw = localStorage.getItem(LAST_IMPORT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LastCookieImportRecord> & Partial<LastCookieImportItem>
    if (Array.isArray(parsed.items)) {
      const items = parsed.items.filter(isValidItem)
      if (items.length === 0 || typeof parsed.imported !== "number" || typeof parsed.at !== "number") return null
      return { items, imported: parsed.imported, at: parsed.at }
    }
    const at = typeof parsed.at === "number" ? parsed.at : null
    if (at !== null && isValidItem(parsed)) {
      return {
        items: [
          {
            sourceId: parsed.sourceId,
            sourceName: parsed.sourceName,
            profileId: parsed.profileId,
            profileName: parsed.profileName,
            imported: parsed.imported,
          },
        ],
        imported: parsed.imported,
        at,
      }
    }
    return null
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

export function resolveInitialSelection(
  sources: readonly DesktopBrowserSource[],
  preferred?: readonly { readonly sourceId: DesktopBrowserImportSourceId; readonly profileId?: string }[],
): {
  readonly selectedIds: readonly DesktopBrowserImportSourceId[]
  readonly profileBySource: Readonly<Record<string, string>>
} {
  const profileBySource: Record<string, string> = {}
  for (const source of sources) {
    profileBySource[source.id] = source.profiles[0]?.id ?? "Default"
  }
  const readySet = new Set(sources.filter((s) => s.status === "ready").map((s) => s.id))
  const selectedIds: DesktopBrowserImportSourceId[] = []
  if (preferred && preferred.length > 0) {
    for (const item of preferred) {
      const match = sources.find((s) => s.id === item.sourceId)
      if (!match) continue
      if (item.profileId && match.profiles.some((p) => p.id === item.profileId)) {
        profileBySource[match.id] = item.profileId
      }
      if (readySet.has(match.id) && !selectedIds.includes(match.id)) selectedIds.push(match.id)
    }
  }
  if (selectedIds.length === 0) {
    const firstReady = sources.find((s) => s.status === "ready")
    if (firstReady) selectedIds.push(firstReady.id)
  }
  return { selectedIds, profileBySource }
}

export function formatSourcesList(names: readonly string[]): string {
  return names.join(", ")
}
