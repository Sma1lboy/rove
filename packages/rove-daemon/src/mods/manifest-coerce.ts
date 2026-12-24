export const MOD_PLATFORMS = ["macos", "linux", "windows"] as const
export type ModPlatform = (typeof MOD_PLATFORMS)[number]

export class ManifestError extends Error {}

export function fail(message: string): never {
  throw new ManifestError(`rove-mod.toml: ${message}`)
}

export function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) fail(`\`${field}\` must be a non-empty string`)
  return value
}

export function asSettingDefault(value: unknown, field: string): string | undefined {
  if (value === undefined || value === false) return undefined
  if (value === true) return "1"
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return asString(value, field)
}

export const TIMEOUT_MIN_MS = 100
export const TIMEOUT_MAX_MS = 600_000

export function asTimeoutMs(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== "number" || !Number.isInteger(value) || value < TIMEOUT_MIN_MS || value > TIMEOUT_MAX_MS) {
    fail(`\`${field}\` must be a whole number of milliseconds between ${TIMEOUT_MIN_MS} and ${TIMEOUT_MAX_MS}`)
  }
  return value
}

export function asCommand(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((v) => typeof v === "string" && v.length > 0)) {
    fail(`\`${field}\` must be a non-empty array of strings (argv form)`)
  }
  return value
}

export function asPlatforms(value: unknown, field: string): ModPlatform[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every((v) => (MOD_PLATFORMS as readonly string[]).includes(v as string))) {
    fail(`\`${field}\` must be an array drawn from ${MOD_PLATFORMS.join(", ")}`)
  }
  return value as ModPlatform[]
}

export function asTableArray(value: unknown, field: string): Record<string, unknown>[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((v) => typeof v === "object" && v !== null && !Array.isArray(v))) {
    fail(`\`[[${field}]]\` must be an array of tables`)
  }
  return value as Record<string, unknown>[]
}

export function asStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && v.length > 0)) {
    fail(`\`${field}\` must be a non-empty array of strings`)
  }
  return value as string[]
}

export function onlyKeys(table: Record<string, unknown>, allowed: readonly string[], at: string): void {
  for (const key of Object.keys(table)) if (!allowed.includes(key)) fail(`${at} has no key \`${key}\``)
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!(allowed as readonly unknown[]).includes(value)) fail(`\`${field}\` must be ${allowed.join(" | ")}`)
  return value as T
}
