import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import type { CheckoutUsage } from "@sma1lboy/rove-core/orchestrator/worktree/disk-usage.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { AliasTask, PtyScope, TeardownScope } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import {
  type BuiltinModId,
  MOD_NOT_INSTALLED,
  builtinModMissingMessage,
  isBuiltinModInstalled,
} from "@sma1lboy/rove-daemon/mods/builtin-mods.ts"
import type { ListeningSocket } from "../tabs/listening-ports.ts"
import type { LaunchSpec, Launched } from "../tabs/tab-launch.ts"
import type { NewTabKind, OpenedTab } from "../tabs/tab-new.ts"
import type { RestoredTabRef } from "../tabs/tab-respawn.ts"
import type { RevivedTab } from "../tabs/tab-revive.ts"
import type { SplitEdit, SplitOutcome } from "../tabs/tab-split.ts"
import type { VerbArgs } from "./flags.ts"

export type Flags = Map<string, string>

export interface ParsedArgs {
  readonly flags: Flags
  readonly pretty: boolean
  readonly help: boolean
}

export { ApiError }

const DAEMON_CODE_PREFIX = /^([A-Z][A-Z0-9_]{2,}): /

export function splitDaemonCode(message: string): { code: string; rest: string } | null {
  const match = DAEMON_CODE_PREFIX.exec(message)
  if (!match?.[1]) return null
  return { code: match[1], rest: message.slice(match[0].length) }
}

export function helpStep(verbName: string): Record<string, unknown> {
  return {
    hint: `run the verb's --help for its exact flag contract, then retry`,
    nextCommandArgs: ["api", verbName, "--help"],
  }
}

type FlagType = "string" | "int" | "uint" | "bool" | "enum" | "csv"

export interface FlagSpec {
  readonly name: string
  readonly type: FlagType
  readonly required?: boolean
  readonly description: string
  readonly values?: readonly string[]
  readonly default?: string
  readonly placeholder?: string
  readonly repeatable?: true
  readonly file?: true | "folder" | "project" | "sent" | "sent-or-url" | "output"
  readonly runs?: true
  readonly emptyOk?: true
}

export interface ApiCaller {
  readonly cli: boolean
  readonly cwd?: string
  readonly daemon?: true
  readonly forwarded?: true
  readonly from?: string
  readonly insideWorktree?: string
}

export function daemonCaller(forwarded: boolean, from?: string): ApiCaller {
  return { cli: false, daemon: true, ...(forwarded ? { forwarded: true as const, ...(from ? { from } : {}) } : {}) }
}

export function cliCaller(): ApiCaller {
  try {
    return { cli: true, cwd: process.cwd() }
  } catch {
    return { cli: true }
  }
}

export const REMOTE_CALLER: ApiCaller = { cli: false }

export interface VerbContext {
  readonly args: VerbArgs
  readonly caller: ApiCaller
  readonly client: DaemonRpc | null
  readonly runtime: ApiRuntime
  readonly once?: string
  readonly signal?: AbortSignal
  readonly progress?: (batch: unknown) => void | Promise<void>
}

type VerbHandler = (ctx: VerbContext) => Promise<unknown>

export const VERB_GROUP_IDS = [
  "discover",
  "read",
  "create",
  "drive",
  "edit",
  "issues",
  "workitems",
  "routine",
  "lifecycle",
  "worktree",
  "feedback",
] as const

export type VerbGroup = (typeof VERB_GROUP_IDS)[number]

export interface VerbSpec {
  readonly name: string
  readonly group: VerbGroup
  readonly brief?: string
  readonly summary: string
  readonly flags: readonly FlagSpec[]
  readonly offline?: boolean
  readonly cliOnly?: boolean
  readonly readsWorktree?: true
  readonly handler: VerbHandler
}

export function verbBrief(verb: Pick<VerbSpec, "brief" | "summary">): string {
  return verb.brief ?? (verb.summary.split(/(?<=[.:;])\s/)[0] as string)
}

export const VERB_ALIASES: Readonly<Record<string, string>> = { "spawn-task": "add" }

export const GROUP_MOD: Partial<Readonly<Record<VerbGroup, BuiltinModId>>> = { issues: "kanban", workitems: "issues" }

export function verbInstalled(verb: VerbSpec): boolean {
  const mod = GROUP_MOD[verb.group]
  return mod === undefined || isBuiltinModInstalled(mod)
}

export function requireVerbInstalled(verb: VerbSpec): void {
  const mod = GROUP_MOD[verb.group]
  if (mod === undefined || isBuiltinModInstalled(mod)) return
  throw new ApiError(`${verb.name}: ${builtinModMissingMessage(mod)}`, MOD_NOT_INSTALLED, {
    hint: `install the ${mod} mod, then retry`,
    nextCommandArgs: ["mod", "install", mod],
  })
}

export interface PromptTarget {
  readonly id: string
  readonly worktreePath: string
  readonly kind?: "task" | "dir"
  readonly vendor?: VendorId
  readonly command?: string
  readonly modelEffort?: string
  readonly model?: string
  readonly profile?: string
  readonly repo?: string
  readonly multiRepo?: boolean
  readonly tab?: string
  readonly newTask?: boolean
  readonly respawn?: boolean
  readonly firstConversation?: boolean
}

export interface DeliveredPrompt {
  readonly session: string
  readonly pane: string
  readonly started: boolean
  readonly engineReady: boolean
  readonly delivered: boolean
  readonly bytes?: number
  readonly promptEcho?: "confirmed" | "unconfirmed"
  readonly frozenTabs?: readonly RestoredTabRef[]
  readonly respawned?: true
  readonly resumed?: true
  readonly newConversation?: true
  readonly previousSessionId?: string
  readonly reason?: string
  readonly failure?: EngineStartFailure
}

export function promptMayHaveLanded(delivered: DeliveredPrompt): boolean {
  return delivered.delivered || delivered.reason !== undefined
}

export interface PromptDeliveryOps {
  deliverHosted(client: DaemonRpc, target: PromptTarget, worktree: string, prompt: string): Promise<DeliveredPrompt>
}

type TaskTabRowWithSession = TaskTabRow & { readonly sessionId?: string }

export interface ApiRuntime {
  isTaskRunning(taskId: string, engineArgv?: readonly string[], scope?: PtyScope): Promise<boolean | null>
  taskTabs(
    taskId: string,
    engineArgv?: readonly string[],
    scope?: PtyScope,
  ): Promise<{ tabs: readonly TaskTabRowWithSession[]; running: boolean | null }>
  liveTaskIds(tasks: readonly AliasTask[]): Promise<ReadonlySet<string> | null>
  menuOption(task: Pick<SerializedTask, "id" | "vendor">, tabId: string): Promise<string | undefined>
  closeTerminalTab(
    client: DaemonRpc,
    taskId: string,
    tabId: string,
  ): Promise<{ kind: TaskTabRow["kind"]; wasAlive: boolean }>
  deliverPrompt(client: DaemonRpc, target: PromptTarget, prompt: string): Promise<DeliveredPrompt>
  openTab(
    client: DaemonRpc,
    target: PromptTarget,
    kind: NewTabKind,
    opts?: { readonly home?: boolean; readonly type?: string },
  ): Promise<OpenedTab>
  launchTab(client: DaemonRpc, spec: LaunchSpec): Promise<Launched>
  splitTab(client: DaemonRpc, taskId: string, tabId: string, worktree: string, edit: SplitEdit): Promise<SplitOutcome>
  reviveTab(
    client: DaemonRpc,
    target: PromptTarget,
    tabId: string,
    worktree: string,
    opts?: {
      readonly replaceExited?: boolean
      readonly awaitEngine?: boolean
      readonly awaitInput?: boolean
      readonly heldBefore?: boolean
      readonly reopening?: true
    },
  ): Promise<RevivedTab>
  resolveRepoRoot(absPath: string): Promise<string>
  isUsableRepo(absPath: string): Promise<boolean>
  inspectRepo(absPath: string): Promise<{ readonly root: string; readonly usable: boolean }>
  isValidBranchName(branch: string): Promise<boolean>
  defaultVendor(): Promise<VendorId | undefined>
  readWorktreeChanges(worktreePath: string): Promise<{ added: number; deleted: number } | null>
  readBranchSignals(
    worktreePath: string,
    recordedBaseRef?: string,
  ): Promise<{
    baseRef: string | null
    ahead: number | null
    behind: number | null
    diff: { files: number; insertions: number; deletions: number } | null
  }>
  tearDownSession(taskId: string, scope?: TeardownScope): Promise<void>
  listeningPorts(): Promise<readonly ListeningSocket[] | null>
  measureCheckout(path: string): Promise<CheckoutUsage>
}
