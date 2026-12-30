import pkg from "@sma1lboy/rove/package.json" with { type: "json" }

export const CURRENT_VERSION: string = pkg.version

export function isNewerSemver(latest: string, current: string): boolean {
  const core = compareSemver(latest, current)
  if (core !== 0) return core > 0
  return comparePrerelease(prereleaseOf(latest), prereleaseOf(current)) > 0
}

function prereleaseOf(version: string): string | undefined {
  const dash = version.indexOf("-")
  return dash === -1 ? undefined : version.slice(dash + 1) || undefined
}

function comparePrerelease(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  const aParts = a.split(".")
  const bParts = b.split(".")
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const av = aParts[i]
    const bv = bParts[i]
    if (av === undefined) return -1
    if (bv === undefined) return 1
    if (av === bv) continue
    const an = /^\d+$/.test(av) ? Number.parseInt(av, 10) : null
    const bn = /^\d+$/.test(bv) ? Number.parseInt(bv, 10) : null
    if (an !== null && bn !== null) return an > bn ? 1 : -1
    if (an !== null) return -1
    if (bn !== null) return 1
    return av > bv ? 1 : -1
  }
  return 0
}

export function compareSemver(aVersion: string, bVersion: string): number {
  const norm = (v: string) => v.split("-")[0] ?? v
  const a = norm(aVersion)
    .split(".")
    .map((s) => Number.parseInt(s, 10))
  const b = norm(bVersion)
    .split(".")
    .map((s) => Number.parseInt(s, 10))
  for (let i = 0; i < 3; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (Number.isNaN(av) || Number.isNaN(bv)) return 0
    if (av > bv) return 1
    if (av < bv) return -1
  }
  return 0
}
