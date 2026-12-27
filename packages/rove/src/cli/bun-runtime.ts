import { type SpawnSyncReturns, spawn, spawnSync } from "node:child_process"
import { constants, accessSync } from "node:fs"
import { homedir } from "node:os"
import { basename, delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import pkg from "../../package.json" with { type: "json" }

export const BUN_OVERRIDE_ENV = "ROVE_BUN"
const NO_BOOTSTRAP_ENV = "ROVE_NO_BUN_BOOTSTRAP"
export const SKIP_VERSION_CHECK_ENV = "ROVE_SKIP_BUN_CHECK"

export const MIN_BUN_VERSION: string = pkg.engines.bun.match(/\d+\.\d+\.\d+/)?.[0] ?? "0.0.0"

interface StaleBun {
  readonly path: string
  readonly version: string
}

export interface BunResolution {
  readonly bun: string | null
  readonly stale: StaleBun | null
  readonly unusable: string | null
}

export interface BunLookup {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
  launcherDir?: string
  isExecutable?: (path: string) => boolean
  bunVersionOf?: (path: string) => string | null
}

const defaultIsExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

const bunFileName = (platform: NodeJS.Platform): string => (platform === "win32" ? "bun.exe" : "bun")

const NPM_BUN_BINARY = "bun.exe"
const NPM_BUN_BESIDE: readonly (readonly string[])[] = [
  ["..", "..", "node_modules"],
  ["..", "..", ".."],
  ["..", "..", "..", ".."],
]

const defaultBunVersionOf = (path: string): string | null => {
  const result = spawnSync(path, ["--version"], { encoding: "utf8", timeout: 5_000 })
  if (result.error || result.status !== 0) return null
  return result.stdout?.split("\n")[0]?.trim() ?? ""
}

export function parseBunVersion(raw: string): string | null {
  return raw.trim().match(/^v?(\d+\.\d+\.\d+)/)?.[1] ?? null
}

export function isBunAtLeast(raw: string, minimum: string = MIN_BUN_VERSION): boolean {
  const found = parseBunVersion(raw)
  const floor = parseBunVersion(minimum)
  if (!found || !floor) return true
  const a = found.split(".").map(Number)
  const b = floor.split(".").map(Number)
  for (let i = 0; i < 3; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (av !== bv) return av > bv
  }
  return true
}

export function bunVersionCheckDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[SKIP_VERSION_CHECK_ENV] === "1"
}

export function bunCandidates(lookup: BunLookup = {}): string[] {
  const env = lookup.env ?? process.env
  const platform = lookup.platform ?? process.platform
  const home = lookup.home ?? env.HOME ?? env.USERPROFILE ?? homedir()
  const binary = bunFileName(platform)
  const candidates: string[] = []

  const override = env[BUN_OVERRIDE_ENV]?.trim()
  if (override) candidates.push(override)

  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter)) {
    if (dir) candidates.push(join(dir, binary))
  }

  const bunInstall = env.BUN_INSTALL?.trim()
  if (bunInstall) candidates.push(join(bunInstall, "bin", binary))
  if (home) candidates.push(join(home, ".bun", "bin", binary))

  const launcherDir = lookup.launcherDir
  if (launcherDir) {
    candidates.push(join(launcherDir, "..", "..", "node_modules", "bun", "bin", binary))
    candidates.push(join(launcherDir, "..", "..", "..", "bun", "bin", binary))
    candidates.push(join(launcherDir, "..", "..", "..", "..", "bun", "bin", binary))
    for (const beside of NPM_BUN_BESIDE) candidates.push(join(launcherDir, ...beside, "bun", "bin", NPM_BUN_BINARY))
  }
  return [...new Set(candidates)]
}

export function resolveBunBinary(lookup: BunLookup = {}): string | null {
  const isExecutable = lookup.isExecutable ?? defaultIsExecutable
  return bunCandidates(lookup).find((candidate) => isExecutable(candidate)) ?? null
}

export function resolveUsableBun(lookup: BunLookup = {}): BunResolution {
  const isExecutable = lookup.isExecutable ?? defaultIsExecutable
  const versionOf = lookup.bunVersionOf ?? defaultBunVersionOf
  if (bunVersionCheckDisabled(lookup.env ?? process.env)) {
    return { bun: resolveBunBinary(lookup), stale: null, unusable: null }
  }
  let stale: StaleBun | null = null
  let unusable: string | null = null
  for (const candidate of bunCandidates(lookup)) {
    if (!isExecutable(candidate)) continue
    const raw = versionOf(candidate)
    if (raw === null) {
      unusable ??= candidate
      continue
    }
    if (isBunAtLeast(raw)) return { bun: candidate, stale, unusable }
    stale ??= { path: candidate, version: parseBunVersion(raw) ?? raw }
  }
  return { bun: null, stale, unusable }
}

export function launcherDirOf(moduleUrl: string): string {
  return dirname(fileURLToPath(moduleUrl))
}

export function launcherNameOf(moduleUrl: string): string {
  return basename(fileURLToPath(moduleUrl)).replace(/\.[cm]?[jt]s$/, "")
}

export function bunInstallerCommand(platform: NodeJS.Platform = process.platform): string[] {
  return platform === "win32"
    ? ["powershell", "-NoProfile", "-Command", "irm bun.sh/install.ps1 | iex"]
    : ["bash", "-c", "set -o pipefail; curl -fsSL https://bun.sh/install | bash"]
}

export function missingBunMessage(
  cliName: string = ROVE_PRODUCT_NAME,
  platform: NodeJS.Platform = process.platform,
): string {
  const primary =
    platform === "win32" ? 'powershell -c "irm bun.sh/install.ps1 | iex"' : "curl -fsSL https://bun.sh/install | bash"
  return [
    `${cliName}: Rove runs on the Bun runtime, and no Bun was found on this machine.`,
    "",
    "Install Bun, then run this command again:",
    `  ${primary}`,
    "  npm install -g bun          # any platform, if you already have npm",
    "",
    "Or install Bun and Rove together in one step:",
    "  curl -fsSL https://rove.run/install.sh | sh",
    "",
    `Already have Bun somewhere unusual? Point Rove at it: ${BUN_OVERRIDE_ENV}=/path/to/bun`,
    "",
  ].join("\n")
}

export function staleBunMessage(bunPath: string, version: string, cliName: string = ROVE_PRODUCT_NAME): string {
  return [
    `${cliName}: this machine's Bun is too old for Rove — found ${version} at ${bunPath}, need ${MIN_BUN_VERSION} or newer.`,
    "",
    "Rove's terminals are built on Bun's PTY API. An older Bun ignores it silently,",
    "so every terminal and engine tab would open empty and stay empty.",
    "",
    "Upgrade Bun, then run this command again:",
    "  bun upgrade                 # Bun installed itself (~/.bun)",
    "  brew upgrade bun            # Homebrew",
    "  npm install -g bun@latest   # npm-managed Bun",
    "",
    `Have a newer Bun elsewhere? Point Rove at it: ${BUN_OVERRIDE_ENV}=/path/to/bun`,
    `Run on this one anyway (unsupported, terminals will be blank): ${SKIP_VERSION_CHECK_ENV}=1`,
    "",
  ].join("\n")
}

export function unusableBunMessage(bunPath: string, cliName: string = ROVE_PRODUCT_NAME): string {
  return [
    `${cliName}: the Bun at ${bunPath} could not be run — \`${bunPath} --version\` failed or never returned.`,
    "",
    "Rove skipped it rather than starting through it, which would hang or fail",
    "with a message from that binary instead of this one.",
    "",
    "Reinstall Bun, then run this command again:",
    "  curl -fsSL https://bun.sh/install | bash",
    "",
    `Have a working Bun elsewhere? Point Rove at it: ${BUN_OVERRIDE_ENV}=/path/to/bun`,
    "",
  ].join("\n")
}

export function canOfferBunInstall(
  env: NodeJS.ProcessEnv = process.env,
  input: { isTTY?: boolean } = process.stdin,
  output: { isTTY?: boolean } = process.stdout,
): boolean {
  if (env[NO_BOOTSTRAP_ENV] === "1") return false
  if (env.CI === "true" || env.CI === "1") return false
  return Boolean(input.isTTY && output.isTTY)
}

type Spawn = (command: string, args: readonly string[], options: object) => SpawnSyncReturns<Buffer>

export function installBun(lookup: BunLookup = {}, spawn: Spawn = spawnSync): string | null {
  const platform = lookup.platform ?? process.platform
  const [command, ...args] = bunInstallerCommand(platform)
  if (!command) return null
  const result = spawn(command, args, { stdio: "inherit" })
  if (result.error || result.status !== 0) return null
  return resolveUsableBun(lookup).bun
}

export function exitCodeOf(result: Pick<SpawnSyncReturns<Buffer>, "status" | "signal">): number {
  if (typeof result.status === "number") return result.status
  if (result.signal) return 128 + (Object.hasOwn(SIGNAL_NUMBERS, result.signal) ? SIGNAL_NUMBERS[result.signal] : 0)
  return 1
}

const SIGNAL_NUMBERS: Record<string, number> = { SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 }

export function relaunchWithBun(
  bun: string,
  entry: string,
  argv: readonly string[],
  cliName: string = ROVE_PRODUCT_NAME,
): Promise<number> {
  const child = spawn(bun, [entry, ...argv], { stdio: "inherit" })
  const forward = (): void => void child.kill("SIGTERM")
  process.on("SIGTERM", forward)
  return new Promise<number>((resolve) => {
    child.once("error", (error) => {
      process.stderr.write(
        `${cliName}: could not start Bun at ${bun}: ${error.message}. Check that this path is executable, or reinstall Bun from https://bun.sh.\n`,
      )
      resolve(1)
    })
    child.once("exit", (status, signal) => resolve(exitCodeOf({ status, signal })))
  }).finally(() => process.off("SIGTERM", forward))
}
