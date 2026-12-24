import { currentComputer } from "../machines/computers.ts"
import { clearArchived } from "../shell/boot/archived-rows.ts"
import { clearBootSnapshot, currentHost } from "../shell/boot/boot-cache.ts"
import { forgetPages } from "../unsent/pages.ts"
import { forgetPairingCaches } from "./relay-cache.ts"

const STORAGE_KEY = "rove.bridge.token"
const OPEN_AUTH_KEY = "rove.bridge.openAuth"
export const GUEST_TOKEN_PREFIX = "guest-"
export const SPACE_TOKEN_PREFIX = "space-"

if (typeof window !== "undefined") {
  try {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("token")
    if (fromLink) {
      localStorage.setItem(STORAGE_KEY, fromLink)
      history.replaceState(null, "", window.location.pathname + window.location.search)
    }
  } catch {}
}

export function storedToken(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function saveToken(token: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, token)
  } catch {}
}

export function rememberedOpenAuth(): boolean {
  try {
    if (typeof localStorage === "undefined") return false
    const raw = localStorage.getItem(OPEN_AUTH_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { host?: unknown; open?: unknown }
    return parsed.open === true && parsed.host === currentHost()
  } catch {
    return false
  }
}

export function rememberOpenAuth(open: boolean): void {
  try {
    if (typeof localStorage === "undefined") return
    if (open) localStorage.setItem(OPEN_AUTH_KEY, JSON.stringify({ host: currentHost(), open: true }))
    else localStorage.removeItem(OPEN_AUTH_KEY)
  } catch {}
}

export function forgetToken(): Promise<void> {
  const forgotten = forgetPairingCaches(currentComputer()?.code ?? "")
  forgetPages()
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(OPEN_AUTH_KEY)
    }
  } catch {}
  clearBootSnapshot()
  clearArchived()
  return forgotten
}
