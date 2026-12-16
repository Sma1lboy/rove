const STORAGE_KEY = "rove.bridge.token"

if (typeof window !== "undefined") {
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("token")
  if (fromLink) {
    localStorage.setItem(STORAGE_KEY, fromLink)
    history.replaceState(null, "", window.location.pathname + window.location.search)
  }
}

export function storedToken(): string | null {
  return localStorage.getItem(STORAGE_KEY)
}

export function saveToken(token: string): void {
  localStorage.setItem(STORAGE_KEY, token)
}

export function forgetToken(): void {
  localStorage.removeItem(STORAGE_KEY)
}
