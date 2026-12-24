import { DEFAULT_PROVIDER_GATEWAY_CONFIG } from "../../../gateway/config.ts"
import { isGatewayKeychainSupported } from "../../../gateway/keychain.ts"
import type { ProviderGatewaySessionEnv, ProviderGatewayStatus } from "../../../gateway/types.ts"
import { optionalString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

function disabledStatus(): ProviderGatewayStatus {
  return {
    enabled: false,
    running: false,
    host: DEFAULT_PROVIDER_GATEWAY_CONFIG.host,
    port: null,
    baseUrl: null,
    injectMode: DEFAULT_PROVIDER_GATEWAY_CONFIG.injectMode,
    keychainSupported: isGatewayKeychainSupported(),
    providers: [],
  }
}

function disabledSessionEnv(): ProviderGatewaySessionEnv {
  return {
    enabled: false,
    running: false,
    baseUrl: null,
    token: null,
    injectMode: DEFAULT_PROVIDER_GATEWAY_CONFIG.injectMode,
  }
}

export const GATEWAY_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "gateway.status",
    handle(_payload, ctx) {
      return ctx.gateway ? ctx.gateway.status() : disabledStatus()
    },
  },
  {
    name: "gateway.sessionEnv",
    handle(_payload, ctx) {
      return ctx.gateway ? ctx.gateway.sessionEnv() : disabledSessionEnv()
    },
  },
  {
    name: "gateway.resetCooldown",
    handle(payload, ctx) {
      const providerId = optionalString(payload, "providerId")
      const reset = ctx.gateway ? ctx.gateway.resetCooldown(providerId) : 0
      return { reset }
    },
  },
  {
    name: "gateway.reload",
    async handle(_payload, ctx) {
      return ctx.gateway ? await ctx.gateway.reload() : disabledStatus()
    },
  },
]
