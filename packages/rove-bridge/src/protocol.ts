/**
 * Wire contract between rove-bridge and the iOS client (docs/IOS.md).
 * JSON text frames over one authenticated WebSocket:
 *   request  {id, op, args}
 *   response {id, ok: true, result} | {id, ok: false, error: {code, message}}
 *   push     {event, data}
 * The op set is a closed allowlist: anything else is `UNKNOWN_OP`, so the
 * bridge never becomes a generic daemon passthrough.
 */

import type { RowStatus, TabStatus } from "@sma1lboy/rove-daemon/daemon/row-status"

export type { RowStatus, TabStatus }
export type { DispatchRow, DispatchSnapshot } from "@sma1lboy/rove-daemon/daemon/dispatch-ledger"

export const BRIDGE_PROTOCOL_VERSION = 1

export const OPS = [
  "hello",
  // The `rove api` verb contract: {verb, params} → the verb's result, or its full error object.
  "api.invoke",
  "tasks.subscribe",
  "tasks.list",
  "engines.list",
  "repos.list",
  "task.create",
  "task.delete",
  "task.land",
  "task.tabs",
  "tab.new",
  "tab.close",
  "term.attach",
  "term.input",
  "term.resize",
  "term.detach",
  // Output the page has parsed, for a stream attached with `acks: true` (terminal-flow.ts).
  "term.ack",
  // Reopen a tab's session when no PTY runs in it (`tab-revive`); the client re-attaches after.
  "term.revive",
  "diff.files",
  "diff.file",
  "diff.refs",
  "attention.dismiss",
  // What this connection's screen shows ({taskId|null, tabId?, ...ViewingFields}), for the daemon's
  // row status and `rove api viewers`.
  "ui.viewing",
  // Web Push for a closed page (push.ts): the VAPID key, whether this browser's endpoint is subscribed
  // under this connection's token, and subscribing/unsubscribing it.
  "push.key",
  "push.status",
  "push.subscribe",
  "push.unsubscribe",
  // How a browser gets in (`sign-in.ts`): the mode and the ones this run offers, and changing it ({mode, password?}).
  "auth.status",
  "auth.setMode",
  // Settings → Connectors → Phone: a fresh device token in a relay link to show as a QR code.
  "phone.pair",
  // Live incremental transcript updates for the web Chat tab (`transcript-feed.ts`).
  "transcript.subscribe",
  "transcript.unsubscribe",
  // The phones that connected with a token `phone.pair` minted ({phones: PairedPhone[]}), and forgetting one ({device}): its token stops working.
  "phone.list",
  "phone.forget",
] as const

export type Op = (typeof OPS)[number]

/** A `phone.list` row: a phone that has connected at least once. `userAgent` is absent until its page reports one. */
export interface PairedPhone {
  readonly device: string
  readonly pairedAt: string
  readonly lastSeenAt: string
  readonly userAgent?: string
  readonly connected: boolean
}

/**
 * The optional fields of `ui.viewing` that say what kind of screen this is. The page sends only
 * `panel`, `panelOpen` and `narrow`; the bridge adds `surface` and `local` from the upgrade request
 * (never from the page). Omitting all of them is valid: an older client still registers.
 */
export interface ViewingFields {
  /** web = a browser page, phone = the app. Set by the bridge. */
  readonly surface?: "web" | "phone"
  /** Same machine as the daemon; false behind a tunnel. Set by the bridge. */
  readonly local?: boolean
  /** This page has a side panel (Files / Diff / Browser): web desktop only. */
  readonly panel?: boolean
  /** The side panel is open right now. */
  readonly panelOpen?: boolean
  /** The page is laid out narrow (phone-width). */
  readonly narrow?: boolean
}

/** The `panel` push: `rove api panel-show` asked the web side panel to show something. Remember
 * `view`/`url`/`path` for `taskId`; if this page is on that task with a panel, bring it up (no
 * focus steal, no task switch). `at` (ms epoch) dedupes a replay. Absent `url`/`path` = just the view.
 */
export type { PanelShowPayload as PanelPush } from "./panels.ts"

/** Incremental (or reset) transcript update pushed to `transcript.subscribe` clients. */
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
}

/** The `browser.probe` op's answer (`args: { url, origin? }`): can this page sit in an iframe? */
export type { FrameProbe as BrowserProbeResult } from "@sma1lboy/rove-daemon/daemon/frame-check"

export type TaskGroup = "waiting-on-you" | "landing" | "ready-for-review" | "working" | "idle" | "unknown"

export type PrChipKind = "conflict" | "failing" | "passing"

export type RowChanges =
  | { readonly added: number; readonly deleted: number; readonly ahead?: number; readonly behind?: number }
  | { readonly unreadable: true }

export interface RowTokenChip {
  readonly text: string
  readonly tone?: string
  readonly source: string
  /** ms epoch; the phone filters on display. */
  readonly expiresAt: number
}

/** A PR as a task row carries it: the task's own (`pr`) or one its session opened (`sessionPrs`). */
export interface TaskRowPr {
  readonly number?: number
  readonly url?: string
  readonly title?: string
  readonly additions?: number
  readonly deletions?: number
  /** `TaskPRStatus.lifecycle`; `unknown` until the first poll lands. */
  readonly lifecycle: string
  readonly checkState: string
  readonly reviewDecision?: string
  readonly mergeable?: string
}

export interface TaskRow {
  readonly id: string
  readonly title: string
  /**
   * What every client calls the row: the engine's own conversation title when it has one (TUI rule,
   * `worktreeRowLabel`), else the stored title / branch / path. `title` stays the stored title, the
   * one a rename dialog edits. Absent from an older bridge: fall back to `title`.
   */
  readonly label: string
  readonly branch: string
  readonly repo: string
  readonly kind: string
  readonly status: string
  /** `taskGroupOf` over the daemon's row status (its rollup's engine state, its tabs' liveness). */
  readonly group: TaskGroup
  readonly rank: number
  /**
   * `forMs` = time in `state`, for display (immune to phone/Mac clock skew).
   * `since` (optional, additive) = when that episode began on the bridge's clock. Clients
   * never need it — they age `forMs` locally — but the feed keys on it, so a new episode in
   * the same state (turn ends, next starts) still pushes a fresh `forMs`.
   * It is the engine state of the daemon's rollup (`rowStatus.state`), kept for clients that read it.
   */
  readonly activity: { readonly state: string; readonly forMs: number; readonly since?: number } | null
  /**
   * The daemon's status for the task row (`row.status`): what the row shows when its tabs are not
   * listed under it. Clients map it with `rove/src/lib/row-status-glyph.ts`. Absent = no reading.
   */
  readonly rowStatus?: RowStatus
  /** The daemon's status of each of the task's tabs, by tab id, pushed with the row. Absent = no reading. */
  readonly tabStatus?: Readonly<Record<string, TabStatus>>
  /** Display name comes from the engine registry; the app never hardcodes vendors. */
  /** `protocol`: the built-in engine a preset runs (a second Claude account is still `claude`); absent when unknown. */
  readonly engine: { readonly id: string | null; readonly name: string; readonly protocol?: string } | null
  /** The model the task was started with, as stored; absent when the engine picked its own. */
  readonly model?: string
  readonly pr: TaskRowPr | null
  /** PRs the task's session opened anywhere (`rove api pr-attach`), newest last; absent = none. */
  readonly sessionPrs?: readonly TaskRowPr[]
  /** The worker's own claim of what it delivered, not a verification. */
  readonly report: { readonly summary: string; readonly at: string } | null
  readonly deleting: boolean
  /** Additive row fields (all optional: absent = not collected / not known). */
  readonly pinned?: boolean
  /** Shared by the attempts of one parallel round (`add --count` / `--agents`); absent on a lone task. */
  readonly groupId?: string
  /** The attempt kept from its round (`update --kept`). */
  readonly kept?: boolean
  /** The owner's free-text notes and checklist for the task (`rove api todo`); absent = none. */
  /** Auto-fix CI is on (`update --auto-fix-ci on`): attempts so far (of 3) and whether it stopped; absent = off. */
  readonly autoFixCi?: { readonly attempts: number; readonly stopped?: true }
  readonly notes?: string
  readonly todos?: readonly { readonly id: string; readonly text: string; readonly done: boolean }[]
  /** Archived (`rove api archive`): only ever in `TasksPayload.archived`, never in `tasks`. */
  readonly archived?: boolean
  /** A task a scheduled routine's firing made (its standing session or one fresh run); kept out of the task list. */
  readonly routine?: boolean
  /** An Ungrouped (No folder) dir task: a No folder session or a projectless routine's run. */
  readonly noProject?: boolean
  /** The chat connector this session answers for; its project sorts below every other. */
  readonly connector?: string
  /** Index in the daemon's own task list: the manual ("default") order. */
  readonly order?: number
  readonly createdAt?: string
  readonly updatedAt?: string
  /** Uncommitted counts from the daemon's `worktree.changes` push; `unreadable` = tracked but git could not be read. Absent = not collected, never zeros. */
  readonly changes?: RowChanges
  /** Live (unexpired when read) plugin tokens. */
  readonly rowTokens?: readonly RowTokenChip[]
  /** The sidebar's one PR chip (row-chips.ts rules); `null` = none. */
  readonly prChip?: PrChipKind | null
  /** The forge was unreachable on the last poll, so `prChip` is the last good value. */
  readonly prChipStale?: boolean
  /** The task has a stored brief (`task.prompt`), so "Run again" has something to run. */
  readonly hasPrompt?: boolean
  /** ISO time an unstarted task's engine starts by itself (`task.scheduleStart`); absent = nothing scheduled. */
  readonly startsAt?: string
  /** Set on a row another registered machine's daemon served (`rove machine add`); absent = this Mac's. `stale` = that machine is unreachable and this is its last known state. */
  readonly machine?: MachineTag
  /** A row of this machine whose files and commands are on that registered machine (`add --workspace-on`): its alias. */
  readonly workspaceOn?: string
  /** The repo across machines (`host/owner/name`, else `root:<sha>`), from the serving daemon; absent outside a repo. Clients group projects by it, else by `repo`. */
  readonly repoId?: string
  /** How many repos beyond the primary this task spans (`task.extraRepos`); absent = one repo. */
  readonly extraRepoCount?: number
  /** The task this one hangs under (`add` from a session, `add --parent`); clients nest a child under it. */
  readonly parentTaskId?: string
  /** What the task's branch was cut from: a branch name, or the parent's HEAD sha for a cut child. Absent on a directory task. */
  readonly baseRef?: string
  /** A child running in that task's directory; absent on a child = it has its own worktree. */
  readonly sharesWorkspaceOf?: string
  /** The directory the task runs in, on its machine; tasks sharing one share its diff. */
  readonly workspace?: string
  /** Backend owns a host-resolvable branch; absent on older bridges, so clients must fail closed. */
  readonly ownsBranch?: boolean
  /** No worktree on disk yet (a task created without a first message); selecting it materializes one with `task.ensureWorktree`, as the TUI does. */
  readonly noWorktree?: true
}

export interface MachineTag {
  readonly id: string
  readonly label: string
  readonly stale?: boolean
}

export interface AttentionRow {
  readonly taskId: string | null
  readonly tabId: string | null
  readonly state: string
  readonly unread: boolean
  readonly at: number
  /** Rate-limited tasks: ISO time the daemon will auto-resume the engine (`quotaResume`). Optional. */
  readonly resumeAt?: string
  /** Routine episodes: the routine's name (the subject is a schedule, not a task). Optional. */
  readonly label?: string
  /** `report_missing` episodes: the delivery id. Dismissal is keyed by it, not by task+tab. Optional. */
  readonly deliveryId?: string
  /** Routine episodes: the schedule's id; `attention.dismissRoutine` clears the episode by it and the Routines page lands on that routine. Optional. */
  readonly automationId?: string
  /** `decision_needed` rows: the gate id, the key into `TasksPayload.gates`. A decision is answered (`gate.answer`), never dismissed. Optional. */
  readonly gateId?: string
}

/** A decision a task put to its owner (docs/design/long-run-controls.md § 3): open, or answered but not yet handed to the engine. */
export interface GateRow {
  /** `g-<n>` */
  readonly id: string
  readonly taskId: string
  /** The tab the answer goes into; `null` = the task's first engine tab. */
  readonly tabId: string | null
  readonly question: string
  /** Empty = free text only. */
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  /** One of the option keys. */
  readonly recommended?: string
  readonly context?: string
  readonly status: "open" | "answered"
  /** Answered gates only: `undelivered` = the engine has not received it ("answered, engine not running"). */
  readonly handoff?: "delivered" | "undelivered"
  readonly createdAt: string
  /** The task's title, since the question's subject is a task the row list may not show. */
  readonly label: string
}

export interface TasksPayload {
  /** Counts the list's changes; a `tasks.patch` push names the one it starts from. Absent from an older bridge. */
  readonly rev?: number
  readonly tasks: readonly TaskRow[]
  readonly attention: readonly AttentionRow[]
  /** Pushed on change like `attention`. Absent from an older bridge: treat as none. */
  readonly gates: readonly GateRow[]
  /** Archived rows (`rove api archive`), kept out of `tasks` so every client hides them; shown only by an Archived view. Absent from an older bridge: treat as none. */
  readonly archived?: readonly TaskRow[]
}

export interface TabRow {
  readonly id: string
  readonly kind: string
  readonly title: string | null
  readonly engineName: string | null
  /** The engine's own name for the conversation (the TUI's `conversationTitle`): a rename, else the engine's title unless it is its bare product name. */
  readonly conversation: string | null
  readonly alive: boolean | null
  readonly engineAlive: boolean | null
  /** How the tab's engine or session ended (`rove api get-task` `.tabs[].exit`); absent while healthy or unknown. */
  readonly exit?: { readonly code: number | null; readonly signal: string | null }
  /** Present while the tab is split: the pane layout (`rove api get-task` `.tabs[].split`). Absent = one pane. */
  readonly split?: SplitView
  /** A viewport tab: the task whose session it shows (`rove api get-task` `.tabs[].viewOf`). Absent = its own session. */
  readonly viewOf?: string
  /** The daemon's status of this tab (`row.status`); `TaskRow.tabStatus` pushes it as it changes. Absent = no reading. */
  readonly status?: TabStatus
}

/** A split layout: panes are leaves named `leaf-N`; `leaf-1` is the tab's own process, the rest are hosted login shells. */
export type SplitNodeView =
  | {
      readonly kind: "leaf"
      readonly id: string
      readonly title: string | null
      readonly own: boolean
      /** A split shell running an engine now (a process walk): its display name. Absent = none found or not walked. */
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
}

export interface Request {
  readonly id: number
  /** A core `Op`, or an area op the server's allowlist names. */
  readonly op: string
  readonly args: Readonly<Record<string, unknown>>
}

export function isCoreOp(op: string): op is Op {
  return (OPS as readonly string[]).includes(op)
}

/** A refusal the client can branch on; `code` is stable, `message` is prose. */
export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** Recovery fields (`hint`, `nextCommandArgs`, refusal data) sent beside `code` and `message`. */
    readonly detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message)
    this.name = "BridgeError"
  }
}

/**
 * Parse one inbound frame. Throws {@link BridgeError} for malformed frames;
 * the caller answers with the frame's `id` when one could be read. `known` is the
 * full allowlist (core ops plus registered area ops).
 */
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

/** The id of a frame that failed {@link parseRequest} after its id was read. */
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

/** What the Rove iPhone app appends to its user agent: `RoveApp/<build> (<model id>; <device id>; <iOS version>)`. */
export interface RoveAppAgent {
  readonly build: string
  /** Apple's model identifier, e.g. `iPhone17,3`. */
  readonly model: string
  /** A short hash of the app's vendor id: the same phone across re-pairs. */
  readonly deviceId: string
  /** The real iOS version: WebKit's own part stops at 18.x on iOS 26. */
  readonly os?: string
}

export function roveAppOf(userAgent: string | undefined): RoveAppAgent | null {
  const m = userAgent ? /\bRoveApp\/(\S+) \(([\w,]+); ([0-9a-f]{8,})(?:; ([\d.]+))?\)/.exec(userAgent) : null
  return m ? { build: m[1], model: m[2], deviceId: m[3], ...(m[4] ? { os: m[4] } : {}) } : null
}
