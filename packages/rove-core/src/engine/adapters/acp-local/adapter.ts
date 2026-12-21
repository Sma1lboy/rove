import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import type { EngineCapabilities, EngineIdentity } from "@sma1lboy/rove-core/types/engine.ts"
import type { EngineSpec } from "../../core/engine-spec.ts"

export const ACP_PROTOCOL = "acp" as const
export const ACP_BRIDGE_SUBCOMMAND = "_acp-bridge" as const

export const acpIdentity: EngineIdentity = {
  shortName: "ACP",
}

export const acpCapabilities: EngineCapabilities = {
  interruptSequence: "\x03",
}

function bridgePrefix(cli?: readonly string[]): readonly string[] {
  if (cli) return [...cli, ACP_BRIDGE_SUBCOMMAND]
  try {
    return [...roveCliInvocation({ sameInstall: true }), ACP_BRIDGE_SUBCOMMAND]
  } catch {
    return ["rove", ACP_BRIDGE_SUBCOMMAND]
  }
}

export function findAcpBridgeSeparator(argv: readonly string[]): { bridgeIndex: number; sepIndex: number } | null {
  const bridgeIndex = argv.findIndex((token) => token === ACP_BRIDGE_SUBCOMMAND)
  if (bridgeIndex < 0) return null
  const sepOffset = argv.slice(bridgeIndex + 1).findIndex((token) => token === "--")
  if (sepOffset < 0) return null
  return { bridgeIndex, sepIndex: bridgeIndex + 1 + sepOffset }
}

export function ensureAcpBridgeWrapped(argv: readonly string[], cli?: readonly string[]): readonly string[] {
  if (argv.length === 0) return argv
  if (findAcpBridgeSeparator(argv)) return argv
  return [...bridgePrefix(cli), "--", ...argv]
}

export function insertAcpBridgeFlags(
  argv: readonly string[],
  flags: readonly string[],
  cli?: readonly string[],
): readonly string[] {
  const wrapped = ensureAcpBridgeWrapped(argv, cli)
  const loc = findAcpBridgeSeparator(wrapped)
  if (!loc) return wrapped
  return [...wrapped.slice(0, loc.sepIndex), ...flags, ...wrapped.slice(loc.sepIndex)]
}

export const ACP_ENGINE_SPEC: EngineSpec = {
  vendor: ACP_PROTOCOL,
  builtin: false,
  displayName: acpIdentity.shortName,
  defaultCommand: [ACP_PROTOCOL],
  capabilities: acpCapabilities,
  identity: acpIdentity,
  hostedStartArgv: (argv) => ensureAcpBridgeWrapped(argv),
  modelArgv: (base, model) => insertAcpBridgeFlags(base, ["--model", model]),
  permissionBypass: {
    argv: (argv) => insertAcpBridgeFlags(argv, ["--bypass-permissions"]),
    present: ["--bypass-permissions"],
  },
  firstMessageArgv: (argv, text) => insertAcpBridgeFlags(argv, ["--prompt", text]),
  sessionIdentity: {
    sessionControlFlags: ["--resume"],
    resumeArgv: (base, sessionId) => insertAcpBridgeFlags(base, ["--resume", sessionId]),
  },
}
