import type { ConnectorFault } from "@sma1lboy/rove-core/connectors/health.ts"

const UP = /^\[event\] ready\b|^\[source\] .*: connected\b/
const LINK_LOST = /^\[source\] .*: (disconnected|reconnecting)\b/

export function linkState(line: string): "up" | "lost" | null {
  if (UP.test(line)) return "up"
  return LINK_LOST.test(line) ? "lost" : null
}

export function exitFault(said: string, code: number | null): ConnectorFault {
  if (/"message":\s*"[^"]*keychain/i.test(said)) return "keychain"
  if (/"subtype":\s*"rate_limit"/.test(said)) return "refused"
  if (code === 3) return "signedOut"
  if (code === 4) return "network"
  return "stopping"
}
