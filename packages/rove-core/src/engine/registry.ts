import type { RemoteNotesFile } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type {
  EngineCapabilities,
  EngineIdentity,
  EngineQuotaUsage,
  EngineUsageSnapshot,
  Message,
} from "@sma1lboy/rove-core/types/engine.ts"
import { BUILTIN_VENDORS, type VendorId, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import type {
  BobAccount,
  ClaudeAccount,
  CodexAccount,
  CopilotAccount,
  DetectDeps,
  EngineAccountStatus,
  KimiAccount,
} from "./account-detect.ts"
import { ACP_ENGINE_ENTRY, ACP_PROTOCOL } from "./acp-local/adapter.ts"
import type { EngineTurnReader } from "./agent-turn.ts"
import { BUILTIN_ENGINES } from "./builtin-engines.ts"
import { CONTRIB_ENGINE_IDS, contribEngineEntry, isContribEngine, pluginEngineIds } from "./contrib-engines.ts"
import { EMPTY_HISTORY } from "./history-readers.ts"
import { type EngineHookAdapter, NoopHookAdapter } from "./hook-adapter.ts"
import type { EngineScreenManifest } from "./screen-state.ts"
import type { EngineSessionIdentity } from "./session-identity.ts"
import {
  type EngineTerminalTitle,
  stripStatusPrefix,
  titleIsPlaceholder,
  titleSessionId,
  titleTurnHint,
} from "./terminal-title.ts"
import type { EngineTurnDetector } from "./turn-detector.ts"
import { UnknownTurnDetector } from "./turn-detector.ts"
import type { VendorHomeDeps } from "./vendor-home.ts"

export interface EngineProfileSpec {
  readonly configDirEnvVar: string
  readonly defaultSourceDir: (deps?: VendorHomeDeps) => string
  readonly sharedSubdirs?: readonly string[]
  readonly mergeJsonFiles?: readonly string[]
}

export interface EngineHistoryReader {
  listSessionIdsForWorktree(worktree: string): Promise<readonly string[]>
  readHistory(sessionId: string): Promise<readonly Message[]>
  readUsageSnapshot?(sessionId: string): Promise<EngineUsageSnapshot | undefined>
  probeContext?(sessionId: string): Promise<void>
  transcriptPath(sessionId: string, worktree: string): Promise<string | null>
  transcriptFile?(sessionId: string, worktree: string, home: string): string
  latestTranscriptMtimeForWorktree(worktree: string): Promise<number>
}

export interface EngineModel {
  readonly id: string
  readonly label?: string
}

type EngineAccount = BobAccount | ClaudeAccount | CodexAccount | CopilotAccount | KimiAccount

export interface EngineIcon {
  readonly viewBox: string
  readonly paths: readonly {
    readonly d: string
    readonly evenodd?: true
    readonly fill?: string
    readonly fade?: readonly [number, number, number, number]
    readonly plate?: true
  }[]
}

export interface EngineRegistryEntry {
  readonly vendor: VendorId
  readonly builtin: boolean
  readonly displayName: string
  readonly icon?: EngineIcon
  readonly defaultCommand: readonly string[]
  readonly effortLevels?: readonly string[]
  readonly effortArgv?: (base: readonly string[], level: string) => readonly string[]
  readonly listModels?: () => Promise<readonly EngineModel[]>
  readonly modelArgv?: (base: readonly string[], model: string) => readonly string[]
  readonly addDirArgv?: (base: readonly string[], dirs: readonly string[]) => readonly string[]
  readonly remoteWorkspace?: {
    readonly argv: (base: readonly string[], linkDir: string) => readonly string[]
    readonly notes: RemoteNotesFile
  }
  readonly hostedStartArgv?: (argv: readonly string[]) => readonly string[]
  readonly permissionBypass?: {
    readonly argv: (argv: readonly string[]) => readonly string[]
    readonly present: readonly string[]
  }
  readonly history: EngineHistoryReader
  readonly detectAccount?: (deps?: DetectDeps) => Promise<EngineAccountStatus<EngineAccount>>
  readonly versionArgs?: readonly string[]
  readonly createHookAdapter: () => EngineHookAdapter
  readonly skillsDir?: () => string | null
  readonly createTurnDetector: () => EngineTurnDetector
  readonly capabilities?: EngineCapabilities
  readonly identity?: EngineIdentity
  readonly terminalTitle?: EngineTerminalTitle
  readonly sessionIdentity?: EngineSessionIdentity
  readonly quotaUsage?: () => Promise<EngineQuotaUsage | null>
  readonly firstMessageDelivery?: "argv" | "paste"
  readonly firstMessageArgv?: (argv: readonly string[], text: string) => readonly string[]
  readonly processNames?: readonly string[]
  readonly trustWorktree?: (worktreePath: string) => void
  readonly trustWorktreeArgv?: (worktrees: readonly string[]) => readonly string[]
  readonly readTurns?: EngineTurnReader
  readonly screenManifest?: EngineScreenManifest
  readonly errorLine?: RegExp
  readonly foreignModel?: (model: string) => boolean
  readonly gatewayEnv?: (gateway: { readonly baseUrl: string; readonly token: string }) => Readonly<
    Record<string, string>
  >
  readonly profileConfig?: EngineProfileSpec
}

export { EMPTY_HISTORY }

function customEngineEntry(vendor: VendorId): EngineRegistryEntry {
  return {
    vendor,
    builtin: false,
    displayName: vendor,
    defaultCommand: [vendor],
    history: EMPTY_HISTORY,
    createHookAdapter: () => new NoopHookAdapter(vendor),
    createTurnDetector: () => new UnknownTurnDetector(vendor),
  }
}

export function engineEntry(vendor: VendorId): EngineRegistryEntry {
  if (isBuiltinVendor(vendor)) return BUILTIN_ENGINES[vendor]
  if (vendor === ACP_PROTOCOL) return ACP_ENGINE_ENTRY
  const custom = customEngineEntry(vendor)
  return isContribEngine(vendor) ? contribEngineEntry(vendor, custom) : custom
}

export function remoteNotesFiles(): readonly RemoteNotesFile[] {
  return BUILTIN_VENDORS.flatMap((id) => BUILTIN_ENGINES[id].remoteWorkspace?.notes ?? [])
}

export function identifiableEngineIds(): readonly VendorId[] {
  return [...BUILTIN_VENDORS, ...CONTRIB_ENGINE_IDS, ...pluginEngineIds()]
}

export function supportsStructuredHistory(vendor: VendorId): boolean {
  return engineEntry(vendor).history.readHistory !== EMPTY_HISTORY.readHistory
}

const ALL_STATUS_PREFIXES: readonly string[] = [
  ...new Set(Object.values(BUILTIN_ENGINES).flatMap((entry) => entry.terminalTitle?.statusPrefixes ?? [])),
]

export function engineStatusPrefixes(vendor: VendorId): readonly string[] {
  const declared = engineEntry(vendor).terminalTitle?.statusPrefixes
  return declared && declared.length > 0 ? declared : ALL_STATUS_PREFIXES
}

export function stripEngineStatusPrefix(title: string, vendor: VendorId | null | undefined): string {
  return stripStatusPrefix(title, vendor ? engineStatusPrefixes(vendor) : ALL_STATUS_PREFIXES)
}

export function engineTitleTurnHint(vendor: VendorId, title: string): "working" | "rest" | null {
  return titleTurnHint(engineEntry(vendor).terminalTitle, title)
}

export function engineSessionIdFromTitle(vendor: VendorId, title: string): string | null {
  return titleSessionId(engineEntry(vendor).terminalTitle, title)
}

export function isEnginePlaceholderTitle(title: string, vendor: VendorId): boolean {
  return titleIsPlaceholder(engineEntry(vendor).terminalTitle, title)
}

export function getCapabilities(vendor: VendorId): EngineCapabilities | undefined {
  return engineEntry(vendor).capabilities
}

export function vendorsWithQuotaProbe(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINES)
    .filter((entry) => entry.quotaUsage)
    .map((entry) => entry.vendor)
}

export function vendorsWithTurnReader(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINES)
    .filter((entry) => entry.readTurns)
    .map((entry) => entry.vendor)
}

export function vendorsWithEffortLevels(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINES)
    .filter((entry) => (entry.effortLevels?.length ?? 0) > 0)
    .map((entry) => entry.vendor)
}
