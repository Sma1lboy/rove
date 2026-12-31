import type { RemoteNotesFile } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type {
  BackgroundCommand,
  EngineCapabilities,
  EngineContextSnapshot,
  EngineIdentity,
  EngineQuotaUsage,
  Message,
} from "@sma1lboy/rove-core/types/engine.ts"
import type { EngineFailureKind } from "@sma1lboy/rove-core/types/start-failure.ts"
import { type VendorId, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import type { EngineUsageLog } from "../../usage-stats/types.ts"
import { ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { HEADLESS_MODES, type HeadlessEngine } from "../headless/live.ts"
import type { ConversationCutter } from "../history/conversation-cut.ts"
import { EMPTY_HISTORY } from "../history/history-readers.ts"
import type { HistoryRange, HistoryWindow } from "../history/history-window.ts"
import { type EngineHookAdapter, NoopHookAdapter } from "../hooks/hook-adapter-base.ts"
import type { EngineActivityDetail } from "../hooks/hook-events.ts"
import type { EngineTurnDetector } from "../hooks/turn-detectors.ts"
import { UnknownTurnDetector } from "../hooks/turn-detectors.ts"
import type {
  BobAccount,
  ClaudeAccount,
  CodexAccount,
  CopilotAccount,
  DetectDeps,
  EngineAccountStatus,
  KimiAccount,
} from "../routing/account-detect.ts"
import { type EngineIcon, MAGPIE_ICON } from "../screen/engine-icons.ts"
import type { EngineScreenManifest } from "../screen/screen-state.ts"
import type { EngineTerminalTitle } from "../screen/terminal-title.ts"
import type { EngineSessionIdentity } from "../session/session-identity.ts"
import type { EngineTurnReader } from "./agent-turn.ts"
import { ACP_ENGINE_ENTRY, BUILTIN_ENGINES } from "./builtin-engines.ts"
import { contribEngineEntry } from "./contrib-engines.ts"
import { sessionProtocol } from "./engine-presets.ts"
import { CONTRIB_ENGINE_SPECS, customEngineSpec, isContribEngine } from "./engine-spec.ts"
import { MAGPIE_ENGINE } from "./magpie.ts"
import type { VendorHomeDeps } from "./vendor-home.ts"

export type { EngineIcon }

export interface EngineProfileSpec {
  readonly configDirEnvVar: string
  readonly defaultSourceDir: (deps?: VendorHomeDeps) => string
  readonly sharedSubdirs?: readonly string[]
  readonly mergeJsonFiles?: readonly string[]
  readonly settingsFile?: string
}

export type MatchSession = (
  worktree: string,
  origin: import("../history/task-transcript.ts").TranscriptOrigin,
) => Promise<string | null>

export interface EngineHistoryReader {
  matchSession?: MatchSession
  sessionMatcher?(): MatchSession
  subagentRootId?(sessionId: string, worktree: string): Promise<string | null>
  listSessionIdsForWorktree(worktree: string): Promise<readonly string[]>
  readHistory(sessionId: string): Promise<readonly Message[]>
  readHistoryWindow?(sessionId: string, range: HistoryRange): Promise<HistoryWindow>
  readUsageSnapshot?(sessionId: string): Promise<EngineContextSnapshot | undefined>
  readSessionModel?(sessionId: string, worktree?: string): Promise<string | null>
  probeContext?(sessionId: string): Promise<void>
  transcriptPath(sessionId: string, worktree: string): Promise<string | null>
  transcriptFile?(sessionId: string, worktree: string, home: string): string
  latestTranscriptMtimeForWorktree(worktree: string): Promise<number>
  cutter?(): Promise<ConversationCutter>
}

export type ModelAsk = "again" | "kept"

export interface EngineModel {
  readonly id: string
  readonly label?: string
}

type EngineAccount = BobAccount | ClaudeAccount | CodexAccount | CopilotAccount | KimiAccount

export interface EngineInstall {
  readonly posix?: string
  readonly windows?: string
  readonly npm?: string
}

export interface EngineRegistryEntry {
  readonly vendor: VendorId
  readonly builtin: boolean
  readonly displayName: string
  readonly icon?: EngineIcon
  readonly defaultCommand: readonly string[]
  readonly install?: EngineInstall
  readonly loginCommand?: string
  readonly afterSignIn?: () => void
  readonly updateCommand?: string
  readonly setupScreen?: RegExp
  readonly trustScreen?: RegExp
  readonly startFailures?: Partial<Readonly<Record<EngineFailureKind, RegExp>>>
  readonly effortLevels?: readonly string[]
  readonly effortArgv?: (base: readonly string[], level: string) => readonly string[]
  readonly listModels?: (ask?: ModelAsk) => Promise<readonly EngineModel[]>
  readonly modelArgv?: (base: readonly string[], model: string) => readonly string[]
  readonly defaultModel?: string
  readonly ownPinArg?: RegExp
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
  readonly programStatus?: { readonly app: string; readonly turnOverWhileWorking: RegExp }
  readonly sessionIdentity?: EngineSessionIdentity
  readonly quotaUsage?: (configDir?: string) => Promise<EngineQuotaUsage | null>
  readonly firstMessageDelivery?: "argv" | "paste"
  readonly firstMessageArgv?: (argv: readonly string[], text: string) => readonly string[]
  readonly processNames?: readonly string[]
  readonly trustWorktree?: (worktreePath: string) => void
  readonly trustWorktreeArgv?: (worktrees: readonly string[], opts?: { readonly exact?: boolean }) => readonly string[]
  readonly readTurns?: EngineTurnReader
  readonly usageLog?: EngineUsageLog
  readonly readTurnFailure?: (session: {
    readonly id?: string
    readonly transcriptPath?: string
  }) => Promise<EngineActivityDetail | null>
  readonly backgroundCommands?: (messages: readonly Message[]) => readonly BackgroundCommand[]
  readonly resumeChanges?: (session: {
    readonly transcriptPath: string
    readonly argv: readonly string[]
    readonly screen: string
  }) => Promise<string | null>
  readonly screenManifest?: EngineScreenManifest
  readonly promptScreen?: EngineScreenManifest
  readonly errorLine?: RegExp
  readonly foreignModel?: (model: string) => boolean
  readonly gatewayEnv?: (gateway: { readonly baseUrl: string; readonly token: string }) => Readonly<
    Record<string, string>
  >
  readonly profileConfig?: EngineProfileSpec
  readonly headless?: HeadlessEngine
}

export { EMPTY_HISTORY }
export {
  engineSpec,
  getCapabilities,
  identifiableEngineIds,
  remoteNotesFiles,
  vendorsWithEffortLevels,
} from "./engine-spec.ts"
export {
  engineSessionIdFromTitle,
  engineStatusPrefixes,
  engineTitleTurnHint,
  isEnginePlaceholderTitle,
  programStatusTurnOver,
  stripEngineStatusPrefix,
} from "./engine-title.ts"

function customEngineEntry(vendor: VendorId): EngineRegistryEntry {
  return {
    ...customEngineSpec(vendor),
    history: EMPTY_HISTORY,
    createHookAdapter: () => new NoopHookAdapter(vendor),
    createTurnDetector: () => new UnknownTurnDetector(vendor),
  }
}

const magpieEntry = (): EngineRegistryEntry => ({
  ...BUILTIN_ENGINES.claude,
  vendor: MAGPIE_ENGINE,
  builtin: false,
  displayName: "Magpie",
  icon: MAGPIE_ICON,
  headless:
    typeof ROVE_HEADLESS_TARGET === "undefined" || ROVE_HEADLESS_TARGET === "rove.magpie"
      ? {
          modes: HEADLESS_MODES,
          effort: "restart",
          load: () => import("./magpie-bot.ts").then((m) => m.runMagpieHeadless),
        }
      : undefined,
})

export function engineEntry(vendor: VendorId): EngineRegistryEntry {
  if (isBuiltinVendor(vendor)) return BUILTIN_ENGINES[vendor]
  if (vendor === MAGPIE_ENGINE && !getCustomEngineIds().includes(vendor)) return magpieEntry()
  if (vendor === ACP_PROTOCOL) return ACP_ENGINE_ENTRY
  const custom = customEngineEntry(vendor)
  return isContribEngine(vendor) ? contribEngineEntry(vendor, custom) : custom
}

export function protocolEntry(vendor: VendorId | undefined): EngineRegistryEntry {
  return engineEntry(sessionProtocol(vendor))
}

export function supportsStructuredHistory(vendor: VendorId): boolean {
  return engineEntry(vendor).history.readHistory !== EMPTY_HISTORY.readHistory
}

export function headlessEngineIds(): readonly VendorId[] {
  return [...Object.keys(BUILTIN_ENGINES), ...Object.keys(CONTRIB_ENGINE_SPECS)].filter(
    (id) => engineEntry(id).headless,
  )
}

export function vendorsWithQuotaProbe(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINES)
    .filter((entry) => entry.quotaUsage)
    .map((entry) => entry.vendor)
}

export function engineUsageLogs(): ReadonlyMap<VendorId, EngineUsageLog> {
  const out = new Map<VendorId, EngineUsageLog>()
  for (const vendor of [...Object.keys(BUILTIN_ENGINES), ...Object.keys(CONTRIB_ENGINE_SPECS)]) {
    const log = engineEntry(vendor).usageLog
    if (log) out.set(vendor, log)
  }
  return out
}

export function vendorsWithTurnReader(): readonly VendorId[] {
  return Object.values(BUILTIN_ENGINES)
    .filter((entry) => entry.readTurns)
    .map((entry) => entry.vendor)
}
