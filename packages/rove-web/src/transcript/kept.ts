export function keptEntries<E>(storageKey: string): E[] {
  try {
    const kept = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as E | E[] | null
    return Array.isArray(kept) ? kept : kept ? [kept] : []
  } catch {
    return []
  }
}

export function keepEntry<E>(storageKey: string, max: number, same: (entry: E) => boolean, entry: E | null): void {
  const others = keptEntries<E>(storageKey).filter((kept) => !same(kept))
  const next = entry ? [entry, ...others].slice(0, max) : others
  for (const kept of [next, next.slice(0, 1)]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(kept))
      return
    } catch {}
  }
  try {
    localStorage.removeItem(storageKey)
  } catch {}
}
