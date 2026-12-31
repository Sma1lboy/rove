import type { SpaceRequestName } from "@sma1lboy/rove-mod-sdk/contract"
import type { ChannelName } from "./channels.ts"
export type {
  PtyCheckedOpenResult,
  PtyDataEventPayload,
  PtyExitEventPayload,
  PtyOpenResult,
  PtyPeekResult,
  PtySessionExit,
  PtySizeEventPayload,
} from "../pty/pty-protocol.ts"

export { attentionInboxItemKey, isAttentionInboxState, isRoutineInboxState } from "./contracts.ts"
export type { EngineQuotaAccount, EngineQuotaOverlay, EngineQuotaUsage, EngineQuotaWindow } from "./contracts.ts"
export {
  ROVE_API_VERSION,
  type ApiEnvelope,
  type ApiErrorBody,
  type ApiParams,
} from "@sma1lboy/rove-mod-sdk/contract"

export {
  CHANNEL_NAMES,
  type CellPixelSize,
  type ChannelName,
  type ChannelPayloads,
  type GraphicsWritePayload,
  type MachineStatusWire,
  type MachinesPayload,
  type NoticeEventPayload,
  type EngineLifecyclePayload,
  type SessionDeliverPayload,
  type TabAddPayload,
  type TabClosePayload,
  type TabOpenPayload,
  type TabRenamePayload,
  type TranscriptActivityPayload,
  type UiPrefsPayload,
  type UiPromptPayload,
  type WorktreeChangesPayload,
  isChannelName,
  normalizeChannelFilter,
} from "./channels.ts"

export {
  DAEMON_PROTOCOL_VERSION,
  MIN_COMPATIBLE_PROTOCOL_VERSION,
  isClientBehind,
  isForeignDaemonHome,
  isProtocolCompatible,
} from "./protocol-compat.ts"

export type DaemonFrame =
  | {
      readonly type: "request"
      readonly id: string
      readonly name: DaemonRequestName
      readonly payload?: unknown
      readonly from?: string
    }
  | {
      readonly type: "response"
      readonly id: string
      readonly name?: string
      readonly payload?: unknown
      readonly error?: DaemonError
    }
  | { readonly type: "event"; readonly name: DaemonEventName; readonly payload: unknown }

export type DaemonRequestName =
  | "hello"
  | "api.invoke"
  | "daemon.status"
  | "daemon.stop"
  | "subscribe"
  | "task.list"
  | "task.get"
  | "task.create"
  | "task.spawn"
  | "task.rename"
  | "task.setBranch"
  | "task.observeLanguage"
  | "task.setVendor"
  | "task.setCommand"
  | "task.delete"
  | "task.land"
  | "task.landPreflight"
  | "task.syncBase"
  | "task.pin"
  | "task.keep"
  | "task.group"
  | "task.connector"
  | "task.notes"
  | "task.autoFixCi"
  | "task.setParent"
  | "task.archive"
  | "task.archivePreflight"
  | "task.archiveFar"
  | "task.archiveFarEnd"
  | "task.deleteFar"
  | "task.scheduleStart"
  | "task.cancelScheduledStart"
  | "task.startScheduledNow"
  | "pendingStart.add"
  | "pendingStart.list"
  | "pendingStart.cancel"
  | "pendingStart.retry"
  | "task.resumeQuota"
  | "task.checkpointList"
  | "task.checkpoint"
  | "task.rewindPlan"
  | "task.rewind"
  | "task.exportBranch"
  | "task.move"
  | "project.move"
  | "task.status"
  | "task.setPrompt"
  | "task.addSessionPr"
  | "project.ensure"
  | "task.openDir"
  | "attachment.append"
  | "task.moveToProject"
  | "project.forget"
  | "task.ensureWorktree"
  | "task.setActive"
  | "task.requireReport"
  | "task.progress"
  | "task.worktreeOnly"
  | "issue.list"
  | "issue.repos"
  | "issue.mutate"
  | "tabs.apply"
  | "tabs.list"
  | "tabs.get"
  | "tabs.reserve"
  | "tabs.release"
  | "status.list"
  | "ui.viewing"
  | "ui.viewers"
  | "owner.active"
  | "panel.show"
  | "activity.answered"
  | "doc.list"
  | "doc.read"
  | "doc.write"
  | "doc.create"
  | "doc.rename"
  | "doc.remove"
  | "doc.restore"
  | "doc.history"
  | "doc.changes"
  | "doc.version"
  | "doc.restoreVersion"
  | "doc.import"
  | "doc.exportPreview"
  | "doc.export"
  | "doc.sharePreview"
  | "doc.share"
  | "doc.follows"
  | "doc.follow"
  | "doc.notice"
  | "worktree.discoverAdoptable"
  | "worktree.legacyAdopted"
  | "worktree.adopt"
  | "worktree.list"
  | "worktree.remove"
  | "engine.reportEvent"
  | "attention.dismiss"
  | "attention.dismissRoutine"
  | "attention.list"
  | "gate.raise"
  | "gate.replace"
  | "gate.answer"
  | "gate.resend"
  | "gate.withdraw"
  | "gate.skip"
  | "gate.unskip"
  | "gate.list"
  | "gate.takeUndelivered"
  | "gate.markDelivered"
  | "workflow.run"
  | "workflow.status"
  | "workflow.stop"
  | "workflow.resume"
  | "page.publish"
  | "page.list"
  | "task.rowToken"
  | "attention.read"
  | "attention.update"
  | "automation.list"
  | "automation.create"
  | "automation.update"
  | "automation.delete"
  | "automation.runs"
  | "automation.runNow"
  | "automation.webhook"
  | "automation.emitEvent"
  | "automation.respond"
  | "inbox.status"
  | "inbox.botRows"
  | "inbox.tokenAdd"
  | "inbox.tokenBind"
  | "inbox.tokenIssue"
  | "inbox.logo"
  | "inbox.tokenRevoke"
  | "inbox.tokenEdit"
  | "inbox.tokenWebhook"
  | "inbox.hook"
  | "inbox.rotate"
  | "inbox.agent"
  | "inbox.deliver"
  | "inbox.message"
  | "inbox.toAgent"
  | "delivery.arm"
  | "delivery.settle"
  | "delivery.report"
  | "delivery.list"
  | "delivery.recent"
  | "dispatch.list"
  | "dispatch.record"
  | "queue.add"
  | "queue.list"
  | "queue.edit"
  | "queue.cancel"
  | "queue.send"
  | "queue.setAside"
  | "participant.invite"
  | "participant.list"
  | "participant.end"
  | "participant.say"
  | "participant.takeBack"
  | "participant.view"
  | "send.check"
  | "task.runnability"
  | "send.admit"
  | "send.release"
  | "workitem.list"
  | "workitem.start"
  | "session.deliver"
  | "pr.check"
  | "pr.merge"
  | "pr.failingChecks"
  | "pr.rerunFailedChecks"
  | "pr.reviewComments"
  | "task.recentEvents"
  | "engine.contextUsage"
  | "agentTurn.list"
  | "taskOutcome.list"
  | "debug.inspect"
  | "ui.reportEvent"
  | "ui.prompt"
  | "ui.promptReply"
  | "mod.press"
  | "mod.submit"
  | SpaceRequestName
  | "tab.open"
  | "tab.close"
  | "terminalTab.close"
  | "terminalTab.closeReply"
  | "terminalTab.rename"
  | "terminalTab.add"
  | "notice.send"
  | "graphics.write"
  | "note.file"
  | "note.list"
  | "note.delete"
  | "gateway.status"
  | "gateway.sessionEnv"
  | "gateway.resetCooldown"
  | "gateway.reload"
  | "mcp.status"
  | "mcp.reload"
  | "mcp.configure"
  | "mcp.token"
  | "mcp.rotateToken"
  | "pty.open"
  | "pty.evict"
  | "pty.openChecked"
  | "pty.write"
  | "pty.writeIf"
  | "pty.resize"
  | "pty.colors"
  | "pty.kill"
  | "pty.detach"
  | "pty.list"
  | "pty.watchStatus"
  | "pty.rename"
  | "pty.peek"
  | "pty.warm"
  | "pty.handoff"
  | "spawn.detached"

export const BLOCKING_RPCS: ReadonlySet<DaemonRequestName> = new Set<DaemonRequestName>([
  "api.invoke",
  "ui.prompt",
  "task.land",
  "workitem.start",
  "automation.runNow",
  "automation.emitEvent",
  "task.startScheduledNow",
  "task.resumeQuota",
  "pr.merge",
  "pr.rerunFailedChecks",
  "pr.reviewComments",
  "task.ensureWorktree",
  "task.spawn",
  "project.ensure",
  "task.moveToProject",
  "worktree.discoverAdoptable",
  "worktree.adopt",
  "worktree.list",
  "worktree.remove",
  "task.checkpoint",
  "task.rewindPlan",
  "task.rewind",
  "task.exportBranch",
  "space.check",
  "space.share",
  "space.unshare",
  "space.links.list",
])

export type SubscribeRole = "gui" | "pane"

export type DaemonEventName =
  | ChannelName
  | "daemon.stopping"
  | "task.delta"
  | "api.progress"
  | `pty.${"data" | "exit" | "size" | "programStatus" | "closed"}`

export interface DaemonError {
  readonly message: string
  readonly name?: string
  readonly data?: unknown
}

export const PTY_STOP_REFUSED = "PtyStopRefused"
export const OLDER_ROVE_STOP_REFUSED = PTY_STOP_REFUSED

export const FOREIGN_HOME_STOP_REFUSED = "ForeignHomeStopRefused"

export const PTY_WRITE_FAILED = "PtyWriteFailed"

export interface PtyWriteResult {
  readonly written?: boolean
  readonly inputAt?: number
  readonly handAt?: number
}

export const INSIDE_WORKTREE = "inside-worktree"

export const TYPED_NOT_SENT = "TYPED_NOT_SENT"

export function mayHaveLanded(err: unknown): boolean {
  return err instanceof Error && "code" in err && (err.code === "UNCONFIRMED" || err.code === TYPED_NOT_SENT)
}

export const AT_MENU = "AWAITING_PERMISSION"

export const ENGINE_DRAFT = "ENGINE_DRAFT"

export const refusedAtDraft = (err: unknown): boolean =>
  err instanceof Error && "code" in err && err.code === ENGINE_DRAFT

export const refusedAtMenu = (err: unknown): boolean => err instanceof Error && "code" in err && err.code === AT_MENU

export const ENGINE_NOT_RUNNING = "ENGINE_NOT_RUNNING"

export const ENGINE_PROBE_FAILED = "ENGINE_PROBE_FAILED"

export const engineGone = (err: unknown): boolean =>
  err instanceof Error && "code" in err && (err.code === ENGINE_NOT_RUNNING || err.code === ENGINE_PROBE_FAILED)

export const HANDOFF_UNSUPPORTED = "HANDOFF_UNSUPPORTED"

export const HANDOFF_IN_PROGRESS = "HANDOFF_IN_PROGRESS"

export const HANDOFF_FAILED = "HANDOFF_FAILED"

export type { SerializedTask } from "../tasks/serialized-task-shape.ts"

export function frameToLine(frame: DaemonFrame): string {
  return `${JSON.stringify(frame)}\n`
}
