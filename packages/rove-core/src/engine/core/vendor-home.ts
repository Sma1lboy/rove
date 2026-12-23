import { existsSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"

export type ConfigHomeVendor = "claude" | "codex" | "copilot" | "kimi"

export type AgentDirVendor = "pi" | "omp"

const VENDOR_HOMES: Readonly<Record<ConfigHomeVendor, { readonly envVar: string; readonly dirName: string }>> = {
  claude: { envVar: "CLAUDE_CONFIG_DIR", dirName: ".claude" },
  codex: { envVar: "CODEX_HOME", dirName: ".codex" },
  copilot: { envVar: "COPILOT_HOME", dirName: ".copilot" },
  kimi: { envVar: "KIMI_CODE_HOME", dirName: ".kimi-code" },
}

const AGENT_DIR_VENDORS: Readonly<Record<AgentDirVendor, { readonly envVar: string; readonly dirName: string }>> = {
  pi: { envVar: "PI_CODING_AGENT_DIR", dirName: ".pi" },
  omp: { envVar: "PI_CODING_AGENT_DIR", dirName: ".omp" },
}

export function userHome(): string {
  const live = process.platform === "win32" ? process.env.USERPROFILE : process.env.HOME
  return live?.trim() || homedir()
}

export function stateDirIsDefault(): boolean {
  return samePath(resolveDaemonHomeDir(), userHome())
}

export interface VendorHomeDeps {
  env(name: string): string | undefined
  home(): string
}

const defaultVendorHomeDeps: VendorHomeDeps = {
  env: (name) => process.env[name],
  home: userHome,
}

export function vendorWriteHomeDeps(home?: string): VendorHomeDeps {
  return home === undefined ? defaultVendorHomeDeps : { env: () => undefined, home: () => home }
}

export function vendorConfigHome(vendor: ConfigHomeVendor, deps: VendorHomeDeps = defaultVendorHomeDeps): string {
  const { envVar, dirName } = VENDOR_HOMES[vendor]
  const override = deps.env(envVar)?.trim()
  if (override) return override
  return path.join(deps.home(), dirName)
}

export function vendorAgentDir(vendor: AgentDirVendor, deps: VendorHomeDeps = defaultVendorHomeDeps): string {
  const { envVar, dirName } = AGENT_DIR_VENDORS[vendor]
  const override = deps.env(envVar)?.trim()
  if (override) return override
  return path.join(deps.home(), dirName, "agent")
}

function depsOf(env: (k: string) => string | undefined, home: string): VendorHomeDeps {
  return { env, home: () => home }
}

export function claudeGlobalConfigPath(env: (k: string) => string | undefined, home: string): string {
  const override = env("CLAUDE_CONFIG_DIR")?.trim()
  if (override) return path.join(override, ".claude.json")
  return path.join(home, ".claude.json")
}

export function codexAuthPath(env: (k: string) => string | undefined, home: string): string {
  return path.join(vendorConfigHome("codex", depsOf(env, home)), "auth.json")
}

export function copilotConfigPath(env: (k: string) => string | undefined, home: string): string {
  return path.join(vendorConfigHome("copilot", depsOf(env, home)), "config.json")
}

export function bobHome(home: string = userHome()): string {
  return path.join(home, ".bob")
}

export function bobTrustPath(home?: string): string {
  return path.join(bobHome(home), "trustedFolders.json")
}

export function bobDbPath(home?: string): string {
  return path.join(bobHome(home), "db", "bob.db")
}

export function bobAuthSecretsPath(home?: string): string {
  return path.join(bobHome(home), "settings", "auth-secrets.json")
}

export function kimiCredentialsPath(env: (k: string) => string | undefined, home: string): string {
  return path.join(vendorConfigHome("kimi", depsOf(env, home)), "credentials", "kimi-code.json")
}

export function skillsDirUnder(root: string, sub = "skills"): string | null {
  return existsSync(root) ? path.join(root, sub) : null
}

export function xdgConfigHome(home: string = userHome()): string {
  return process.env.XDG_CONFIG_HOME?.trim() || path.join(home, ".config")
}

export function xdgDataHome(home: string = userHome()): string {
  return process.env.XDG_DATA_HOME?.trim() || path.join(home, ".local", "share")
}
