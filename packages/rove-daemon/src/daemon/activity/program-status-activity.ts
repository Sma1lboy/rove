import { logDaemonError } from "../infra/crash-log"
import { statusActivity } from "../pty/osc-signals"
import { normalizeLimit } from "../quota/quota-message"
import type { AttentionInboxStore } from "../stores/attention-inbox"
import { type DeliveryDeps, trackDeliveryTurn } from "../stores/delivery-ops"
import type { DaemonActivityRegistry } from "./activity-registry"
import type { OpenTurns } from "./open-turns"
import type { ProgramStatusEvent } from "./program-status-event"

const DEFAULT_AUTH_GRACE_MS = 3_000
const STATUS_KEY = /^(.+?)::(tab-\d+)(?:::(leaf-\d+))?$/

export interface ProgramStatusActivityOptions {
  readonly authGraceMs?: number
  readonly now?: () => number
  readonly turns?: Pick<OpenTurns, "report">
  readonly turnOver?: (app: string | undefined, msg: string | undefined) => boolean
  readonly promptClosed?: (taskId: string, tabId: string, at: number) => void
  readonly reportFailure?: (taskId: string, tabId: string, at: number) => Promise<boolean>
}

function isStale(previous: ProgramStatusEvent | undefined, event: ProgramStatusEvent): boolean {
  if (event.guessed && (previous?.generation === event.generation || event.status?.state !== "blocked")) return true
  if (!previous) return false
  if (previous.generation !== event.generation || changedHost(previous, event)) return previous.at > event.at
  return previous.revision >= event.revision
}

function changedHost(previous: ProgramStatusEvent, event: ProgramStatusEvent): boolean {
  return previous.host !== undefined && event.host !== undefined && previous.host !== event.host
}

export function programStatusActivity(
  activity: DaemonActivityRegistry,
  taskExists: (id: string) => boolean,
  inbox?: Pick<
    AttentionInboxStore,
    "record" | "deleteEpisode" | "claimStatus" | "takenBeforeBoot" | "settledBeforeBoot" | "held"
  >,
  deliveries?: DeliveryDeps,
  ownerOf: (taskId: string, tabId: string) => string = (id) => id,
  options?: ProgramStatusActivityOptions,
): (event: ProgramStatusEvent) => Promise<void> {
  const authGraceMs = options?.authGraceMs ?? DEFAULT_AUTH_GRACE_MS
  const now = options?.now ?? Date.now
  const seen = new Map<string, { event: ProgramStatusEvent; owns?: () => boolean }>()
  const pendingAuth = new Map<
    string,
    { event: ProgramStatusEvent; since: number; timer: ReturnType<typeof setTimeout> }
  >()

  const apply = async (event: ProgramStatusEvent, taskId: string, tabId: string): Promise<void> => {
    if (!taskExists(taskId)) return
    const previous = seen.get(event.key)
    if (isStale(previous?.event, event)) return
    const ownClaim = previous?.owns?.() === true
    if (previous && changedHost(previous.event, event) && previous.event.at === event.at) {
      const owns = ownClaim ? previous.owns : resume(event, taskId, tabId)
      seen.set(event.key, { event, owns })
      return
    }
    if (previous?.event.status?.state === "blocked" && event.status?.state !== "blocked")
      options?.promptClosed?.(taskId, tabId, event.at - 1)
    const next: { event: ProgramStatusEvent; owns?: () => boolean } = { event }
    seen.delete(event.key)
    seen.set(event.key, next)
    if (seen.size > 4096) {
      const first = seen.keys().next().value
      if (first !== undefined) seen.delete(first)
    }
    await take(
      event,
      taskId,
      tabId,
      next,
      ownClaim,
      !previous && inbox?.takenBeforeBoot(taskId, tabId, event.at) === true,
    )
    await inbox?.claimStatus(taskId, tabId, event.at).catch((err) => logDaemonError("program-status-mark", err))
  }

  const resume = (event: ProgramStatusEvent, taskId: string, tabId: string): (() => boolean) | undefined => {
    if (event.status?.state !== "working" || tabId.includes("::")) return
    const { kind, detail } = statusActivity(event.status, options?.turnOver?.(event.status.app, event.status.msg))
    const state = activity.stateOf(taskId, tabId)
    if (kind !== "turn-start" || (state !== undefined && state !== "idle")) return
    if (activity.hasHookSince(taskId, tabId, event.at)) return
    return activity.reportProgramStatus(taskId, tabId, kind, detail, undefined, event.at)
  }

  const take = async (
    event: ProgramStatusEvent,
    taskId: string,
    tabId: string,
    next: { owns?: () => boolean },
    ownClaim: boolean,
    taken: boolean,
  ): Promise<void> => {
    if (tabId.includes("::")) return await takePane(event, taskId, tabId, taken)
    if (event.status === null) {
      if (ownClaim) {
        activity.reportProgramStatus(taskId, tabId, "turn-interrupted", undefined, undefined, event.at)
        if (!event.reset) await options?.turns?.report(taskId, tabId, "turn-interrupted", event.at)
        await inbox?.deleteEpisode(taskId, tabId)
      } else if (
        !taken &&
        (inbox?.held(taskId, tabId)?.at ?? event.at) < event.at &&
        !activity.hasHookSince(taskId, tabId, 0)
      ) {
        activity.reportProgramStatus(taskId, tabId, "turn-interrupted", undefined, undefined, event.at)
        await inbox?.record(taskId, "session-end", undefined, tabId, event.at)
      }
      return
    }
    const { state } = event.status
    if (taken && (state === "idle" || (state !== "working" && inbox?.settledBeforeBoot(taskId, tabId, event.at))))
      return
    const dialog = state === "blocked" && event.status.kind !== "auth"
    if (!ownClaim && !dialog && activity.hasHookSince(taskId, tabId, event.at)) return
    if (state === "error" && !event.status.msg && options?.reportFailure) {
      if (!taken && (await options.reportFailure(taskId, tabId, event.at))) return
      if (seen.get(event.key) !== next) return
    }
    const said = statusActivity(event.status, options?.turnOver?.(event.status.app, event.status.msg))
    const read = said.kind === "turn-failed" ? { ...said, detail: normalizeLimit(said.detail) } : said
    const filed = taken && state === "error" ? inbox?.held(taskId, tabId) : undefined
    const report = filed?.at === event.at ? { ...read, detail: filed.detail } : read
    next.owns = activity.reportProgramStatus(taskId, tabId, report.kind, report.detail, undefined, event.at)
    await options?.turns?.report(taskId, tabId, report.kind, event.at)
    const closed = deliveries ? await trackDeliveryTurn(deliveries, taskId, tabId, report.kind, report.detail) : false
    if (state === "idle") await inbox?.deleteEpisode(taskId, tabId)
    else if (!closed && !taken) await inbox?.record(taskId, report.kind, report.detail, tabId, event.at)
  }

  const takePane = async (event: ProgramStatusEvent, taskId: string, tabId: string, taken: boolean): Promise<void> => {
    const { status, at } = event
    if (status?.state !== "blocked") {
      activity.clearTab(taskId, tabId)
      await inbox?.deleteEpisode(taskId, tabId)
      return
    }
    const { kind, detail } = statusActivity(status)
    activity.report(taskId, kind, detail, tabId, undefined, undefined, at, at)
    if (!taken) await inbox?.record(taskId, kind, detail, tabId, at)
  }

  return async (event) => {
    const [, keyTask, keyTab, leaf] = STATUS_KEY.exec(event.key) ?? []
    if (!keyTask || !keyTab) return
    const tabId = leaf ? `${keyTab}::${leaf}` : keyTab
    const taskId = ownerOf(keyTask, keyTab)
    if (!taskExists(taskId)) return
    const pending = pendingAuth.get(event.key)
    if (isStale(pending?.event ?? seen.get(event.key)?.event, event)) return
    if (pending) {
      clearTimeout(pending.timer)
      pendingAuth.delete(event.key)
    }
    if (authGraceMs > 0 && event.status?.state === "blocked" && event.status.kind === "auth") {
      const since = pending && pending.event.generation === event.generation ? pending.since : event.at
      const delay = authGraceMs - Math.max(0, now() - since)
      if (delay > 0) {
        const timer = setTimeout(() => {
          if (pendingAuth.get(event.key)?.timer !== timer) return
          pendingAuth.delete(event.key)
          void apply(event, taskId, tabId).catch((err) => logDaemonError("program-status-auth-grace", err))
        }, delay)
        timer.unref?.()
        pendingAuth.set(event.key, { event, since, timer })
        return
      }
    }
    await apply(event, taskId, tabId)
  }
}
