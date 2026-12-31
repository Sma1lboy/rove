import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { argvHasFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { permissionBypassEnabled } from "@sma1lboy/rove-core/state/prefs/permission-bypass.ts"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { coerceVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { engineSpec } from "../core/engine-spec.ts"

export function engineCommandKey(vendor: VendorId): string {
  return `engineCommand.${vendor}`
}

export function engineNameKey(vendor: VendorId): string {
  return `engineName.${vendor}`
}

export function engineDisplayName(vendor: VendorId): string {
  const override = getPersistedString(engineNameKey(vendor))?.trim()
  return override || engineSpec(vendor).displayName
}

export function humanizeSlug(id: string): string {
  return id
    .split(/[-_]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
}

export function engineRenamedFrom(vendor: VendorId, override: string): string | undefined {
  const name = override.trim()
  const base = engineSpec(vendor).displayName
  if (!name || name === base || name === humanizeSlug(vendor)) return undefined
  return base
}

export function defaultEngineCommand(vendor: VendorId | undefined): readonly string[] {
  return engineSpec(coerceVendorId(vendor)).defaultCommand
}

export function engineInstallWay(
  vendor: VendorId,
  platform: NodeJS.Platform = process.platform,
): { readonly command: string; readonly needsNpm: boolean } | undefined {
  const ways = engineSpec(coerceVendorId(vendor)).install
  const own = platform === "win32" ? ways?.windows : ways?.posix
  if (own) return { command: own, needsNpm: false }
  return ways?.npm ? { command: `npm install -g ${ways.npm}`, needsNpm: true } : undefined
}

export function parseEngineCommand(command: string): string[] {
  const out: string[] = []
  let token = ""
  let hasToken = false
  let quote: '"' | "'" | null = null
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (quote) {
      if (ch === quote) quote = null
      else token += ch
      continue
    }
    if (ch === "\\" && command[i + 1] === "'") {
      token += "'"
      hasToken = true
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      hasToken = true
      continue
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        out.push(token)
        token = ""
        hasToken = false
      }
      continue
    }
    token += ch
    hasToken = true
  }
  if (hasToken) out.push(token)
  return out
}

export function interactiveEngineCommand(
  vendor: VendorId | undefined,
  effort?: string,
  model?: string,
): readonly string[] {
  const v: VendorId = coerceVendorId(vendor)
  const override = getPersistedString(engineCommandKey(v))?.trim()
  const base = (() => {
    if (override) {
      const argv = parseEngineCommand(override)
      if (argv.length > 0) return argv
    }
    return defaultEngineCommand(v)
  })()
  return withEngineHostedArgs(withEngineModel(withEngineEffort(base, v, effort), v, model), v)
}

export function withEngineHostedArgs(argv: readonly string[], vendor: VendorId | undefined): readonly string[] {
  const entry = engineSpec(coerceVendorId(vendor))
  const bypass = entry.permissionBypass
  const bypassed =
    bypass && permissionBypassEnabled() && !bypass.present.some((f) => argvHasFlag(argv, f)) ? bypass.argv(argv) : argv
  const args = entry.terminalTitle?.launchArgs
  const titled = args && args.length > 0 ? [...bypassed, ...args] : bypassed
  return entry.hostedStartArgv?.(titled) ?? titled
}

export function withEngineEffort(
  argv: readonly string[],
  vendor: VendorId | undefined,
  effort: string | undefined,
): readonly string[] {
  const trimmed = effort?.trim()
  if (!trimmed) return argv
  const entry = engineSpec(coerceVendorId(vendor))
  if (!entry.effortLevels?.includes(trimmed)) return argv
  return entry.effortArgv?.(argv, trimmed) ?? argv
}

export function withEngineModel(
  argv: readonly string[],
  vendor: VendorId | undefined,
  model: string | undefined,
): readonly string[] {
  const trimmed = model?.trim()
  if (!trimmed) return argv
  return engineSpec(coerceVendorId(vendor)).modelArgv?.(argv, trimmed) ?? argv
}

export { argvHasFlag }

export function roveApiInvocation(): string {
  const quote = (a: string): string => (/^[A-Za-z0-9_/.:=-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`)
  try {
    return [...roveCliInvocation(), "api"].map(quote).join(" ")
  } catch {
    return "rove api"
  }
}

/**
 * The system-prompt protocols live in `./worktree-protocol.ts`: they resolve
 * through `sessionProtocol()` in `engine-presets.ts`, which imports THIS
 * module, so putting them here would close an import cycle.
 *
 * Anything gating on "is this a claude launch" belongs behind
 * `sessionProtocol()`, never a literal id compare.
 */
