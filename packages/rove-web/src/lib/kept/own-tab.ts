const THIS_TAB = () => sessionStorage
const EVERY_TAB = () => localStorage

function read(box: () => Storage, key: string): string | null {
  try {
    return box().getItem(key)
  } catch {
    return null
  }
}

function write(box: () => Storage, key: string, value: string): void {
  try {
    box().setItem(key, value)
  } catch {}
}

export const lastUsed = (key: string): string | null => read(EVERY_TAB, key)

export function ownTab(key: string): string {
  const own = read(THIS_TAB, key)
  if (own !== null) return own
  const last = lastUsed(key) ?? ""
  write(THIS_TAB, key, last)
  return last
}

export function keepOwnTab(key: string, value: string, forNewTabs = true): void {
  write(THIS_TAB, key, value)
  if (forNewTabs) write(EVERY_TAB, key, value)
}
