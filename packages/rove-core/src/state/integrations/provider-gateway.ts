import { parseProviderGatewayConfig } from "@sma1lboy/rove-daemon/gateway/config.ts"
import type {
  GatewayBindHost,
  GatewayInjectMode,
  GatewayProviderConfig,
  ProviderGatewayConfig,
  ProviderGatewaySessionEnv,
} from "@sma1lboy/rove-daemon/gateway/types.ts"
import { loadStateFile, updateStateFile } from "../store.ts"

export const PROVIDER_GATEWAY_STATE_KEY = "providerGateway"

export interface GatewayEndpointEnv {
  readonly baseUrl: string
  readonly token: string
}

export function readRawProviderGatewayConfig(): unknown {
  return loadStateFile()[PROVIDER_GATEWAY_STATE_KEY]
}

export function loadProviderGatewayConfig(): ProviderGatewayConfig {
  return parseProviderGatewayConfig(readRawProviderGatewayConfig()).config
}

export function updateProviderGatewayConfig(
  mutate: (current: ProviderGatewayConfig) => ProviderGatewayConfig,
): ProviderGatewayConfig {
  let saved: ProviderGatewayConfig = loadProviderGatewayConfig()
  updateStateFile((state) => {
    const current = parseProviderGatewayConfig(state[PROVIDER_GATEWAY_STATE_KEY]).config
    saved = mutate(current)
    state[PROVIDER_GATEWAY_STATE_KEY] = saved
    return undefined
  })
  return saved
}

export function setProviderGatewayEnabled(
  enabled: boolean,
  opts?: { readonly host?: GatewayBindHost; readonly port?: number; readonly injectMode?: GatewayInjectMode },
): ProviderGatewayConfig {
  return updateProviderGatewayConfig((current) => ({
    ...current,
    enabled,
    ...(opts?.host !== undefined ? { host: opts.host } : {}),
    ...(opts?.port !== undefined ? { port: opts.port } : {}),
    ...(opts?.injectMode !== undefined ? { injectMode: opts.injectMode } : {}),
  }))
}

export function upsertGatewayProvider(provider: GatewayProviderConfig): ProviderGatewayConfig {
  return updateProviderGatewayConfig((current) => {
    const next = current.providers.filter((p) => p.id !== provider.id)
    next.push(provider)
    return { ...current, providers: next }
  })
}

export function removeGatewayProvider(id: string): {
  readonly config: ProviderGatewayConfig
  readonly removed: boolean
} {
  let removed = false
  const config = updateProviderGatewayConfig((current) => {
    const next = current.providers.filter((p) => p.id !== id)
    removed = next.length !== current.providers.length
    return { ...current, providers: next }
  })
  return { config, removed }
}

export interface GatewayEnvRpc {
  request<T = unknown>(name: string, payload?: unknown): Promise<T>
}

export async function fetchHeadlessGatewayEnv(client: GatewayEnvRpc): Promise<GatewayEndpointEnv | undefined> {
  const cfg = loadProviderGatewayConfig()
  if (!cfg.enabled || cfg.injectMode !== "headless") return undefined
  try {
    const res = await client.request<ProviderGatewaySessionEnv>("gateway.sessionEnv", {})
    if (!res?.running || res.injectMode !== "headless" || !res.baseUrl || !res.token) return undefined
    return { baseUrl: res.baseUrl, token: res.token }
  } catch {
    return undefined
  }
}
