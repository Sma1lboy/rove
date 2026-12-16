export interface Computer {
  readonly server: string
  readonly code: string
  readonly token: string
  readonly name?: string
}

const LIST_KEY = "rove.relay.computers"
const CURRENT_KEY = "rove.relay"
const TOKEN_KEY = "rove.bridge.token"

const same = (a: Pick<Computer, "server" | "code">, b: Pick<Computer, "server" | "code">): boolean =>
  a.server === b.server && a.code === b.code

function isComputer(v: unknown): v is Computer {
  if (!v || typeof v !== "object") return false
  const c = v as Record<string, unknown>
  return typeof c.server === "string" && typeof c.code === "string" && typeof c.token === "string"
}

export function savedComputers(): Computer[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LIST_KEY) ?? "[]")
    return Array.isArray(raw) ? raw.filter(isComputer) : []
  } catch {
    return []
  }
}

export function currentComputer(): Pick<Computer, "server" | "code"> | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CURRENT_KEY) ?? "null")
    return isComputer({ token: "", ...(raw && typeof raw === "object" ? raw : {}) }) ? (raw as Computer) : null
  } catch {
    return null
  }
}

export const isCurrent = (c: Computer): boolean => {
  const current = currentComputer()
  return current !== null && same(current, c)
}

export function rememberComputer(c: Computer): void {
  const old = savedComputers()
  const known = old.find((o) => same(o, c))
  const merged = { ...known, ...c, ...(c.name || !known?.name ? {} : { name: known.name }) }
  localStorage.setItem(LIST_KEY, JSON.stringify([...old.filter((o) => !same(o, c)), merged]))
}

export function nameCurrentComputer(name: string): void {
  const current = savedComputers().find(isCurrent)
  if (current && current.name !== name) rememberComputer({ ...current, name })
}

export function openComputer(c: Computer): void {
  localStorage.setItem(CURRENT_KEY, JSON.stringify({ server: c.server, code: c.code }))
  localStorage.setItem(TOKEN_KEY, c.token)
}

export function forgetComputer(c: Computer): void {
  if (isCurrent(c)) {
    localStorage.removeItem(CURRENT_KEY)
    localStorage.removeItem(TOKEN_KEY)
  }
  localStorage.setItem(LIST_KEY, JSON.stringify(savedComputers().filter((o) => !same(o, c))))
}

export const PAIR_HASH = "#pair"
