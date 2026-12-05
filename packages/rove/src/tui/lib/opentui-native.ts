import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { OPENTUI_CORE_VERSION } from "@opentui/core"

export const STOCK_OPENTUI_ENV = "ROVE_STOCK_OPENTUI"

export interface NativeLibProbe {
  readonly platform: string
  readonly arch: string
  readonly env: Record<string, string | undefined>
  readonly coreVersion: string
  readonly resolve: (id: string) => string
  readonly readText: (path: string) => string
}

export function roveNativeLibPath(probe: NativeLibProbe): string | null {
  if (probe.env[STOCK_OPENTUI_ENV] === "1") return null
  try {
    const manifestPath = probe.resolve(`@sma1lboy/opentui-rove-${probe.platform}-${probe.arch}/package.json`)
    const manifest = JSON.parse(probe.readText(manifestPath)) as { opentui?: string; lib?: string }
    if (!manifest.lib || !manifest.opentui || manifest.opentui !== probe.coreVersion) return null
    return join(dirname(manifestPath), manifest.lib)
  } catch {
    return null
  }
}

export function installedRoveNativeLibPath(): string | null {
  const require = createRequire(import.meta.url)
  return roveNativeLibPath({
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    coreVersion: OPENTUI_CORE_VERSION,
    resolve: (id) => require.resolve(id),
    readText: (path) => readFileSync(path, "utf8"),
  })
}
