export const SEEN_VERSION_KEY = "rove.whatsNewSeenVersion"

export const lastUsedVersion: string | null = globalThis.localStorage?.getItem(SEEN_VERSION_KEY) ?? null

const semver = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number)

export function newer(a: string, b: string): boolean {
  const [x, y] = [semver(a), semver(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

export const usedBefore = (version: string, used: string | null = lastUsedVersion): boolean =>
  used !== null && newer(version, used)
