const STORAGE_KEY = "rove-web-token"

function remembered(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY)?.trim() ?? ""
  } catch {
    return ""
  }
}

function remember(token: string): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, token)
  } catch {}
}

function readToken(): string {
  if (typeof document !== "undefined") {
    const injected = document
      .querySelector('meta[name="rove-web-token"]')
      ?.getAttribute("content")
      ?.trim()
    if (injected) {
      remember(injected)
      return injected
    }
    const saved = remembered()
    if (saved) return saved
  }
  return (
    (import.meta.env?.VITE_ROVE_WEB_TOKEN as string | undefined)?.trim() ?? ""
  )
}

let cached: string | null = null

export function webToken(): string {
  if (cached === null) cached = readToken()
  return cached
}

export function withWebTokenQuery(url: string): string {
  const token = webToken()
  if (!token) return url
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`
}
