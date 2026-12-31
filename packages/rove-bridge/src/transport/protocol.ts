import type { RewindRow } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import type { FarArchiveProblem } from "@sma1lboy/rove-daemon/daemon/contracts/archive-contracts.ts"
import type { Gate } from "@sma1lboy/rove-daemon/daemon/contracts/gate-contracts.ts"
import type { RowStatus, TabStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"

export type { RowStatus, TabStatus }
export type {
  ArchiveBlock,
  ArchivePreflightRow,
  FarArchiveProblem,
} from "@sma1lboy/rove-daemon/daemon/contracts/archive-contracts.ts"
import type { CheckpointsLeft } from "@sma1lboy/rove-daemon/daemon/contracts/child-contracts.ts"
export interface TaskDeleted {
  readonly status: string
  readonly checkpointsLeft?: readonly CheckpointsLeft[]
}
export type { PublishedRepo } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
export type { DispatchRow, DispatchSnapshot } from "@sma1lboy/rove-daemon/daemon/stores/dispatch-ledger.ts"
export type { DiskText, TextWrite } from "@sma1lboy/rove-daemon/text-file.ts"
export type {
  DocChanges,
  DocExportPreview,
  DocSharedPage,
  DocSharePreview,
  DocFollowWhy,
  DocSession,
  DocVersion,
  DocVersions,
  ListedHistory,
  RestoredText,
} from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
export type Pasted = { readonly pasted: true } | { readonly pasted: false; readonly reason: "no-agent" | "not-ready" }
export type * from "@sma1lboy/rove-daemon/daemon/contracts/participant-contracts.ts"
export type { WidgetRow, WidgetsPayload } from "../widgets/row.ts"

export const BRIDGE_PROTOCOL_VERSION = 1

export const OPS = [
  "hello",
  "api.invoke",
  "tasks.subscribe",
  "tasks.list",
  "tasks.archived",
  "engines.list",
  "repos.list",
  "task.create",
  "task.delete",
  "task.land",
  "task.tabs",
  "tasks.tabs",
  "tab.new",
  "tab.close",
  "term.attach",
  "term.input",
  "term.paste",
  "term.resize",
  "term.colors",
  "term.detach",
  "term.ack",
  "term.revive",
  "diff.files",
  "diff.file",
  "diff.refs",
  "attention.dismiss",
  "ui.viewing",
  "owner.active",
  "push.key",
  "push.status",
  "push.subscribe",
  "push.unsubscribe",
  "auth.status",
  "auth.setMode",
  "phone.pair",
  "transcript.subscribe",
  "transcript.unsubscribe",
  "live.subscribe",
  "live.unsubscribe",
  "phone.list",
  "phone.forget",
  "pairing.pending",
  "pairing.decide",
  "browser.proxyGrant",
  "browser.previewProof",
  "browser.portState",
  "media.open",
  "guest.share",
  "guest.stop",
  "guest.list",
  "participant.invite",
  "participant.end",
  "participant.list",
  "widgets.subscribe",
  "widgets.unsubscribe",
  "widgets.allow",
  "widgets.stop",
  "widgets.refresh",
] as const

export type Op = (typeof OPS)[number]

export interface PairedPhone {
  readonly device: string
  readonly pairedAt: string
  readonly lastSeenAt: string
  readonly userAgent?: string
  readonly connected: boolean
}

export interface ViewingFields {
  readonly surface?: "web" | "phone"
  readonly local?: boolean
  readonly panel?: boolean
  readonly panelOpen?: boolean
  readonly narrow?: boolean
  readonly nativeBrowser?: boolean
  readonly localProxy?: boolean
}

export type { PanelShowPayload as PanelPush } from "../feeds/panels.ts"

export interface TranscriptUpdatePush {
  readonly taskId: string
  readonly tab?: string
  readonly reset?: boolean
  readonly source: "history" | "terminal"
  readonly history?: {
    readonly sessionId?: string
    readonly messages: readonly unknown[]
    readonly firstIndex: number
    readonly totalMessages?: number
  }
  readonly terminal?: {
    readonly tail: readonly string[]
  }
  readonly cursor: string | null
  readonly olderCursor?: string | null
  readonly startedOver?: boolean
}

export type { FrameProbe as BrowserProbeResult } from "@sma1lboy/rove-daemon/daemon/infra/frame-check.ts"

export type TaskGroup = "waiting-on-you" | "landing" | "ready-for-review" | "working" | "idle" | "unknown"

export type PrChipKind = "conflict" | "failing" | "passing"

export type RowChanges =
  | {
      readonly added: number
      readonly deleted: number
      readonly ahead?: number
      readonly behind?: number
      readonly head?: string
    }
  | { readonly unreadable: true; readonly noRepo?: true }

export interface RowTokenChip {
  readonly text: string
  readonly tone?: string
  readonly source: string
  readonly expiresAt: number
}

export interface TaskRowPr {
  readonly number?: number
  readonly url?: string
  readonly title?: string
  readonly additions?: number
  readonly deletions?: number
  readonly lifecycle: string
  readonly checkState: string
  readonly reviewDecision?: string
  readonly mergeable?: string
  readonly mergeState?: string
  readonly baseRef?: string
  readonly headSha?: string
}

export interface BotSaid {
  readonly text?: string
  readonly from?: "you"
  readonly fresh?: true
  readonly quiet?: true
}

export interface TaskRow {
  readonly id: string
  readonly title: string
  readonly label: string
  readonly branch: string
  readonly repo: string
  readonly kind: string
  readonly status: string
  readonly group: TaskGroup
  readonly rank: number
  readonly activity: { readonly state: string; readonly forMs: number; readonly since?: number } | null
  readonly rowStatus?: RowStatus
  readonly tabStatus?: Readonly<Record<string, TabStatus>>
  readonly engine: { readonly id: string | null; readonly name: string; readonly protocol?: string } | null
  readonly model?: string
  readonly pr: TaskRowPr | null
  readonly sessionPrs?: readonly TaskRowPr[]
  readonly report: { readonly summary: string; readonly at: string } | null
  readonly deleting: boolean
  readonly pinned?: boolean
  readonly muted?: true
  readonly groupId?: string
  readonly groupTitle?: string
  readonly kept?: boolean
  readonly autoFixCi?: { readonly attempts: number; readonly stopped?: true }
  readonly notes?: string
  readonly todos?: readonly { readonly id: string; readonly text: string; readonly done: boolean }[]
  readonly archived?: boolean
  readonly routine?: boolean
  readonly noProject?: boolean
  readonly connector?: string
  readonly inboxBot?: true
  readonly botSaid?: BotSaid
  readonly order?: number
  readonly createdAt?: string
  readonly updatedAt?: string
  readonly changes?: RowChanges
  readonly rowTokens?: readonly RowTokenChip[]
  readonly prChip?: PrChipKind | null
  readonly prChipStale?: boolean
  readonly hasPrompt?: boolean
  readonly startsAt?: string
  readonly machine?: MachineTag
  readonly workspaceOn?: string
  readonly repoId?: string
  readonly extraRepoCount?: number
  readonly parentTaskId?: string
  readonly dispatcherTaskId?: string
  readonly baseRef?: string
  readonly sharesWorkspaceOf?: string
  readonly workspace?: string
  readonly ownsBranch?: boolean
  readonly noWorktree?: true
  readonly worktreeRemoved?: true
}

export interface MachineTag {
  readonly id: string
  readonly label: string
  readonly stale?: boolean
}

export interface AttentionRow {
  readonly pane?: string
  readonly episodeKey?: string
  readonly later?: boolean
  readonly taskId: string | null
  readonly tabId: string | null
  readonly state: string
  readonly unread: boolean
  readonly at: number
  readonly resumeAt?: string
  readonly label?: string
  readonly deliveryId?: string
  readonly automationId?: string
  readonly gateId?: string
  readonly owed?: boolean
  readonly interrupted?: {
    readonly reason: "engine_exit" | "restart" | "limit"
    readonly startedAt: number
    readonly stoppedAt: number
    readonly resumingAt?: number
    readonly needs?: string
  }
}

export interface GateRow extends Omit<Gate, "status" | "answer" | "forward" | "press" | "workflow" | "skipped"> {
  readonly held?: boolean
  readonly status: "open" | "answered"
  readonly answer?: { readonly option?: string; readonly text?: string }
  readonly label: string
}

export interface TasksPayload {
  readonly rev?: number
  readonly tasks: readonly TaskRow[]
  readonly attention: readonly AttentionRow[]
  readonly gates: readonly GateRow[]
  readonly archived?: readonly TaskRow[]
  readonly archivedKey?: string
  readonly inboxChannels?: readonly InboxChannelRow[]
  readonly inboxStamp?: number
  readonly farArchives?: readonly FarArchiveProblem[]
}

export interface InboxChannelRow {
  readonly id: string
  readonly createdAt: string
  readonly name: string
  readonly icon?: string
}

export interface TabRow {
  readonly id: string
  readonly kind: string
  readonly title: string | null
  readonly engineName: string | null
  readonly engineProtocol?: string | null
  readonly conversation: string | null
  readonly alive: boolean | null
  readonly engineAlive: boolean | null
  readonly updating?: { readonly remainingMs: number }
  readonly exit?: {
    readonly code: number | null
    readonly signal: string | null
    readonly failure?: EngineStartFailure
  }
  readonly split?: SplitView
  readonly viewOf?: string
  readonly rewinds?: readonly RewindRow[]
  readonly status?: TabStatus
}

export type { RewindRow }

export type SplitNodeView =
  | {
      readonly kind: "leaf"
      readonly id: string
      readonly title: string | null
      readonly own: boolean
      readonly engineName?: string
    }
  | { readonly kind: "group"; readonly orientation: "row" | "column"; readonly children: readonly SplitNodeView[] }

export interface SplitView {
  readonly root: SplitNodeView
  readonly activeLeafId: string
}

export interface DiffFileRow {
  readonly path: string
  readonly status: string
  readonly added: number | null
  readonly deleted: number | null
  readonly scope: "branch" | "working"
  readonly committed?: { readonly status: string; readonly added: number | null; readonly deleted: number | null }
}

export interface Request {
  readonly id: number
  readonly op: string
  readonly args: Readonly<Record<string, unknown>>
}

export function isCoreOp(op: string): op is Op {
  return (OPS as readonly string[]).includes(op)
}

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message)
    this.name = "BridgeError"
  }
}

export function parseRequest(raw: string, known: (op: string) => boolean = isCoreOp): Request {
  let frame: unknown
  try {
    frame = JSON.parse(raw)
  } catch {
    throw new BridgeError("BAD_FRAME", "frame is not JSON")
  }
  if (!frame || typeof frame !== "object" || Array.isArray(frame))
    throw new BridgeError("BAD_FRAME", "frame is not an object")
  const { id, op, args } = frame as Record<string, unknown>
  if (typeof id !== "number" || !Number.isSafeInteger(id))
    throw new BridgeError("BAD_FRAME", "frame needs an integer id")
  if (typeof op !== "string" || !known(op)) {
    throw Object.assign(new BridgeError("UNKNOWN_OP", `unknown op: ${String(op)}`), { requestId: id })
  }
  if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args))) {
    throw Object.assign(new BridgeError("BAD_ARGS", "args must be an object"), { requestId: id })
  }
  return { id, op, args: (args ?? {}) as Record<string, unknown> }
}

export function requestIdOf(err: unknown): number | null {
  const id = err && typeof err === "object" && "requestId" in err ? err.requestId : null
  return typeof id === "number" ? id : null
}

export function str(args: Readonly<Record<string, unknown>>, name: string): string {
  const v = args[name]
  if (typeof v !== "string" || v.length === 0) throw new BridgeError("BAD_ARGS", `${name} must be a non-empty string`)
  return v
}

export function optStr(args: Readonly<Record<string, unknown>>, name: string): string | undefined {
  const v = args[name]
  if (v === undefined || v === null || v === "") return undefined
  if (typeof v !== "string") throw new BridgeError("BAD_ARGS", `${name} must be a string`)
  return v
}

export function optInt(
  args: Readonly<Record<string, unknown>>,
  name: string,
  min: number,
  max: number,
): number | undefined {
  const v = args[name]
  if (v === undefined || v === null) return undefined
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new BridgeError("BAD_ARGS", `${name} must be an integer in ${min}..${max}`)
  }
  return v
}

export function optBool(args: Readonly<Record<string, unknown>>, name: string): boolean {
  const v = args[name]
  if (v === undefined || v === null) return false
  if (typeof v !== "boolean") throw new BridgeError("BAD_ARGS", `${name} must be a boolean`)
  return v
}

export function responseOk(id: number, result: unknown): string {
  return JSON.stringify({ id, ok: true, result: result ?? {} })
}

export function responseError(
  id: number | null,
  code: string,
  message: string,
  detail?: Readonly<Record<string, unknown>>,
): string {
  return JSON.stringify({ id, ok: false, error: { ...detail, code, message } })
}

export function pushEvent(event: string, data: unknown): string {
  return JSON.stringify({ event, data })
}

export interface RoveAppAgent {
  readonly build: string
  readonly model: string
  readonly deviceId: string
  readonly os?: string
}

export const PAIR_CODE_LENGTH = 8

export function normalizePairCode(typed: string): string | null {
  const code = typed
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/U/g, "V")
  return code.length === PAIR_CODE_LENGTH ? code : null
}

export const pairRoom = (code: string): string => `rove-pair-${code}`

export interface PairingRequest {
  readonly id: string
  readonly userAgent: string
  readonly name?: string
  readonly ip?: string
  readonly place?: string
  readonly requestedAt: string
  readonly verify: string
}

export function describeAgent(userAgent: string | undefined): { device: string; app: string; system: string } {
  const ua = userAgent ?? ""
  const app = roveAppOf(ua)
  if (app) return { device: app.model, app: `Rove ${app.build}`, system: app.os ? `iOS ${app.os}` : "iOS" }
  const version = (re: RegExp): string => (re.exec(ua)?.[1] ?? "").replaceAll("_", ".")
  const systems: [RegExp, string, string][] = [
    [/(?:iPhone|CPU) OS ([\d_]+)/, "iOS", /iPad/.test(ua) ? "iPad" : "iPhone"],
    [/Android ([\d.]+)/, "Android", "Android"],
    [/Mac OS X ([\d_.]+)/, "macOS", "Mac"],
    [/Windows NT ([\d.]+)/, "Windows", "Windows PC"],
    [/(Linux)/, "Linux", "Linux"],
  ]
  const os = systems.find(([re]) => re.test(ua))
  const browsers: [RegExp, string][] = [
    [/RoveDesktop\/([\d.]+)/, "Rove Desktop"],
    [/Electron\/([\d.]+)/, "Rove Desktop"],
    [/Edg\/([\d.]+)/, "Edge"],
    [/Firefox\/([\d.]+)/, "Firefox"],
    [/Chrome\/([\d.]+)/, "Chrome"],
    [/Version\/([\d.]+).*Safari/, "Safari"],
  ]
  const browser = browsers.find(([re]) => re.test(ua))
  const osVersion = os && (os[1] === "iOS" || os[1] === "Android") ? version(os[0]) : ""
  return {
    device: os?.[2] ?? "Unknown device",
    app: browser ? `${browser[1]} ${version(browser[0]).split(".")[0]}`.trim() : "Unknown",
    system: os ? `${os[1]} ${osVersion}`.trim() : "Unknown",
  }
}

export function roveAppOf(userAgent: string | undefined): RoveAppAgent | null {
  const m = userAgent ? /\bRoveApp\/(\S+) \(([\w,]+); ([0-9a-f]{8,})(?:; ([\d.]+))?\)/.exec(userAgent) : null
  return m ? { build: m[1], model: m[2], deviceId: m[3], ...(m[4] ? { os: m[4] } : {}) } : null
}
