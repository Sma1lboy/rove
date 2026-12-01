import { spawnSync } from "node:child_process"
import { platform } from "node:os"
import type { GatewayKeySource, GatewayProviderConfig } from "./types.ts"

export const GATEWAY_KEYCHAIN_SERVICE = "rove-provider-gateway"

export interface GatewayKeychainRef {
  readonly service: string
  readonly account: string
}

export interface GatewayCredentialDeps {
  run(argv: readonly string[]): { stdout: string; exitCode: number }
  platform(): string
  env(): NodeJS.ProcessEnv
}

const defaultDeps: GatewayCredentialDeps = {
  run(argv) {
    const [cmd, ...rest] = argv
    const proc = spawnSync(cmd ?? "", rest, { encoding: "utf8", shell: false })
    return { stdout: proc.stdout ?? "", exitCode: proc.status ?? -1 }
  },
  platform: () => platform(),
  env: () => process.env,
}

export function gatewayKeychainRef(providerId: string, accountOverride?: string): GatewayKeychainRef {
  return {
    service: GATEWAY_KEYCHAIN_SERVICE,
    account: accountOverride?.trim() || `provider:${providerId}`,
  }
}

export function defaultProviderKeyEnv(providerId: string): string {
  const normalized = providerId
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
  return `ROVE_GATEWAY_KEY_${normalized || "PROVIDER"}`
}

export function effectiveProviderKeyEnv(provider: Pick<GatewayProviderConfig, "id" | "apiKeyEnv">): string {
  return provider.apiKeyEnv?.trim() || defaultProviderKeyEnv(provider.id)
}

export function isGatewayKeychainSupported(deps: GatewayCredentialDeps = defaultDeps): boolean {
  return deps.platform() === "darwin"
}

export function unsupportedKeychainMessage(providerId: string, envVar?: string): string {
  const name = envVar?.trim() || defaultProviderKeyEnv(providerId)
  return `OS Keychain storage is only wired for macOS (via the \`security\` CLI). On this OS, export ${name} in the daemon environment instead — Rove will never write API keys to plain files.`
}

export function setGatewayProviderKey(
  providerId: string,
  secret: string,
  opts?: { readonly account?: string; readonly deps?: GatewayCredentialDeps },
): boolean {
  const deps = opts?.deps ?? defaultDeps
  if (!isGatewayKeychainSupported(deps)) return false
  const trimmed = secret.trim()
  if (!trimmed) return false
  const ref = gatewayKeychainRef(providerId, opts?.account)
  const { exitCode } = deps.run([
    "security",
    "add-generic-password",
    "-U",
    "-s",
    ref.service,
    "-a",
    ref.account,
    "-w",
    trimmed,
  ])
  return exitCode === 0
}

export function getGatewayKeychainKey(
  providerId: string,
  opts?: { readonly account?: string; readonly deps?: GatewayCredentialDeps },
): string | null {
  const deps = opts?.deps ?? defaultDeps
  if (!isGatewayKeychainSupported(deps)) return null
  const ref = gatewayKeychainRef(providerId, opts?.account)
  const { stdout, exitCode } = deps.run([
    "security",
    "find-generic-password",
    "-s",
    ref.service,
    "-a",
    ref.account,
    "-w",
  ])
  if (exitCode !== 0) return null
  const value = stdout.replace(/\r?\n$/, "")
  return value.length > 0 ? value : null
}

export function deleteGatewayProviderKey(
  providerId: string,
  opts?: { readonly account?: string; readonly deps?: GatewayCredentialDeps },
): boolean {
  const deps = opts?.deps ?? defaultDeps
  if (!isGatewayKeychainSupported(deps)) return false
  const ref = gatewayKeychainRef(providerId, opts?.account)
  const { exitCode } = deps.run(["security", "delete-generic-password", "-s", ref.service, "-a", ref.account])
  return exitCode === 0
}

export function resolveProviderApiKey(
  provider: Pick<GatewayProviderConfig, "id" | "keychainAccount" | "apiKeyEnv">,
  deps: GatewayCredentialDeps = defaultDeps,
): { readonly key: string; readonly source: Exclude<GatewayKeySource, "none"> } | null {
  const keychainKey = getGatewayKeychainKey(provider.id, { account: provider.keychainAccount, deps })
  if (keychainKey) return { key: keychainKey, source: "keychain" }
  const envName = effectiveProviderKeyEnv(provider)
  const envValue = deps.env()[envName]?.trim()
  if (envValue) return { key: envValue, source: "env" }
  return null
}

export function describeProviderKeySource(
  provider: Pick<GatewayProviderConfig, "id" | "keychainAccount" | "apiKeyEnv">,
  deps: GatewayCredentialDeps = defaultDeps,
): GatewayKeySource {
  const resolved = resolveProviderApiKey(provider, deps)
  return resolved ? resolved.source : "none"
}
