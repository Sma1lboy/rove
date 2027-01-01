import { type DaemonRpc, resolveActiveTaskId } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { type AskDaemon, giveBackDocNote, takeDocNote } from "@sma1lboy/rove-core/engine/hooks/doc-note.ts"
import { roveApiInvocation } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { startFailureText } from "@sma1lboy/rove-core/engine/session/start-failure.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { whenReopened } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type SkipVerdict, deliveryFooter } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import {
  type SerializedTask,
  TYPED_NOT_SENT,
  mayHaveLanded,
  refusedAtMenu,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { IssueStatus } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { assertNotEmptySuccess } from "../../review/empty-success-guard.ts"
import { wakeExitedBot } from "../../runtime/bot-wake.ts"
import {
  noReplyAddress,
  ownSession,
  readOwnDispatcher,
  recordSend,
  resolveDispatcherTab,
  unconfirmedSender,
  withPeerProvenance,
} from "../../runtime/dispatcher.ts"
import { modPrompt } from "../../runtime/mod-prompt.ts"
import { activityView, readActivityRegistry } from "../../tabs/activity-view.ts"
import { handoffBrief } from "../../tabs/handoff-brief.ts"
import { replaceDeadTab, withUnsentPrompt } from "../../tabs/handoff-replace.ts"
import { ptyScopeOf } from "../../tabs/pty-scope.ts"
import { awaitingChoiceError, tabsAwaitingChoice } from "../../tabs/send-menu-guard.ts"
import { F } from "../../verbs/flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep, promptMayHaveLanded } from "../../verbs/types.ts"
import { daemonOf, simpleRpc, taskToActOn } from "../handler-helpers.ts"
import { assertQueueFlags, giveToHost, hostTakes, noteTarget, queueIfBusy } from "../session/handlers-queue.ts"
import { markGateAnswersDelivered, takeOwedGateAnswers } from "../work/handlers-gates.ts"
export { getTask } from "../../verbs/verb-get-task.ts"
export { list } from "../../verbs/verb-list.ts"

export async function issueUpdate(ctx: VerbContext): Promise<unknown> {
  const title = ctx.args.str("title")
  const body = ctx.args.str("body")
  const task = ctx.args.str("task")
  const status = ctx.args.enumOf<IssueStatus>("status")
  if (title === undefined && body === undefined && task === undefined && status === undefined) {
    throw new ApiError("issue-update requires --title, --body, --task, and/or --status", "MISSING_FLAG")
  }
  const repoRoot = ctx.args.requireRepo("repo")
  const id = ctx.args.int("id")
  let state: unknown
  if (title !== undefined || body !== undefined || task !== undefined) {
    const link = task === undefined ? {} : { taskId: task === "none" ? null : task }
    state = await simpleRpc(ctx, "issue.mutate", { repoRoot, op: { type: "update", id, title, body, ...link } })
  }
  if (status !== undefined) {
    state = await simpleRpc(ctx, "issue.mutate", { repoRoot, op: { type: "setStatus", id, status } })
  }
  return state
}

export function requirePromptText(ctx: VerbContext, verb: string): string {
  const text = ctx.args.promptText()
  if (text === undefined) throw new ApiError("--prompt (or --prompt-file) is required", "MISSING_FLAG", helpStep(verb))
  return text
}

async function resolveSendTask(
  ctx: VerbContext,
  daemon: DaemonRpc,
  tab: string | undefined,
): Promise<{ taskId: string; tab: string | undefined }> {
  const explicit = ctx.args.str("task-id")
  if (explicit) return { taskId: explicit, tab }
  const own = await readOwnDispatcher(daemon)
  if (own?.dispatcher) {
    const { dispatcher } = own
    return { taskId: dispatcher.taskId, tab: tab ?? (await resolveDispatcherTab(ctx.runtime, daemon, dispatcher)) }
  }
  if (own) throw noReplyAddress(own.self)
  const named = ctx.caller.cli ? process.env.ROVE_TASK_ID : undefined
  if (named) throw await unconfirmedSender(daemon, named)
  const active = await resolveActiveTaskId(daemon)
  if (!active) {
    throw new ApiError("no --task-id given and no active task — open a task first or pass --task-id", "MISSING_TARGET")
  }
  return { taskId: active, tab }
}

interface ReplaceRollback {
  undo?: () => Promise<void>
}

export async function send(ctx: VerbContext): Promise<unknown> {
  const rollback: ReplaceRollback = {}
  try {
    return await sendNow(ctx, rollback)
  } catch (err) {
    await rollback.undo?.().catch(() => {})
    throw err
  }
}

interface SendOptions {
  readonly tab: string | undefined
  readonly replace: boolean
  readonly pick: { readonly command?: string; readonly model?: string; readonly effort?: string }
  readonly prompt: string
  readonly reviewed: boolean | undefined
  readonly respawn: boolean | undefined
  readonly viaProject: string | undefined
}

function parseSendOptions(ctx: VerbContext): SendOptions {
  const tab = ctx.args.str("tab")
  if (tab === "new") {
    const parent = ctx.args.str("task-id")
    const command = ctx.args.str("command")
    const text = ctx.args.promptText()
    throw new ApiError(
      "send delivers into a conversation that exists; start a new one in the same directory with `add --no-worktree`",
      "BAD_TAB",
      {
        hint: "`add --no-worktree` nests under the calling session, or under --parent ID",
        nextCommandArgs: [
          "api",
          "add",
          ...(parent ? ["--parent", parent] : []),
          "--no-worktree",
          ...(command ? ["--command", command] : []),
          ...(text ? ["--prompt", text] : []),
        ],
      },
    )
  }
  if (tab && !/^tab-[A-Za-z0-9-]+$/.test(tab)) {
    throw new ApiError(`--tab must be a tab id like tab-2 (got ${JSON.stringify(tab)})`, "BAD_TAB")
  }
  const replace = ctx.args.bool("replace") === true
  if (replace && !tab) {
    throw new ApiError("--replace takes over one dead tab; pass --tab tab-N", "BAD_FLAG", helpStep("send"))
  }
  const pick = {
    command: ctx.args.str("command"),
    model: ctx.args.raw("model")?.trim(),
    effort: ctx.args.raw("effort")?.trim(),
  }
  if ((pick.command || pick.model || pick.effort) && !replace) {
    throw new ApiError(
      "--command, --model and --effort set the engine that takes over a dead tab; pass --tab tab-N --replace (another engine in a new conversation is `add --no-worktree --command`)",
      "BAD_FLAG",
      helpStep("send"),
    )
  }
  const prompt = replace ? (ctx.args.promptText() ?? "") : requirePromptText(ctx, "send")
  const reviewed = ctx.args.bool("reviewed-handoff")
  if (reviewed && (!replace || !prompt.trim())) {
    throw new ApiError("--reviewed-handoff needs --replace and a nonempty prompt", "BAD_FLAG", helpStep("send"))
  }
  const respawn = ctx.args.bool("respawn")
  assertQueueFlags(ctx)
  if (respawn && tab === undefined) {
    throw new ApiError(
      "--respawn addresses one frozen tab; pass --tab tab-N (got --tab <canonical>)",
      "BAD_FLAG",
      helpStep("send"),
    )
  }
  const rawRepo = ctx.args.str("repo")
  const viaProject = rawRepo === undefined ? undefined : ctx.args.repoPath("repo", rawRepo)
  if (viaProject && (ctx.args.str("task-id") || tab || replace)) {
    throw new ApiError(
      "--repo starts a new session in that project's checkout; it conflicts with --task-id, --tab and --replace",
      "CONFLICTING_FLAGS",
      helpStep("send"),
    )
  }
  return { tab, replace, pick, prompt, reviewed, respawn, viaProject }
}

const quotesTranscript = (opts: SendOptions): boolean => opts.replace && !opts.reviewed

async function resolveSendTarget(
  ctx: VerbContext,
  daemon: DaemonRpc,
  opts: SendOptions,
): Promise<{ taskId: string; tab: string | undefined; task: SerializedTask; prompt: string }> {
  if (opts.viaProject) {
    await assertNotEmptySuccess(daemon, ctx, opts.prompt)
    const saved = await daemon.request<{ repo: string }>("project.ensure", { repo: opts.viaProject })
    const res = await daemon.request<{ task: SerializedTask }>("task.openDir", {
      dir: saved.repo,
      title: deriveTitleFromPrompt(opts.prompt),
    })
    return { taskId: res.task.id, tab: opts.tab, task: res.task, prompt: opts.prompt }
  }
  const sendTo = await resolveSendTask(ctx, daemon, opts.tab)
  const task = await taskToActOn(daemon, sendTo.taskId)
  const prompt =
    quotesTranscript(opts) && sendTo.tab
      ? [await handoffBrief(ctx, task, sendTo.tab, "send"), opts.prompt].filter(Boolean).join("\n\n")
      : opts.prompt
  await assertNotEmptySuccess(daemon, ctx, prompt)
  return { taskId: sendTo.taskId, tab: sendTo.tab, task, prompt }
}

async function admitAndArmDelivery(
  ctx: VerbContext,
  daemon: DaemonRpc,
  taskId: string,
  tab: string | undefined,
  respawn: boolean | undefined,
  prompt: string,
  task: SerializedTask,
): Promise<{ claimId: string | undefined; deliveryId: string | undefined }> {
  const expectReport = ctx.args.bool("expect-report") === true
  const pinnedTab = tab ? { tabId: tab } : {}
  const armed = expectReport || task.requireReport === true
  const self = armed ? await ownSession(daemon).catch(() => null) : null
  const sender = self ? { fromTaskId: self.taskId, fromTabId: self.tabId } : {}
  const admit = ctx.args.bool("if-runnable")
    ? await daemon.request<AdmitReply>("send.admit", {
        taskId,
        ...(tab ? { tabId: tab } : {}),
        ...(respawn ? { respawn } : {}),
        expectReport,
        promptHead: prompt,
        ...sender,
      })
    : undefined
  if (admit?.skipped) {
    throw new ApiError(`not sent: ${admit.skipped.reason}`, "SKIPPED", {
      taskId,
      skipped: admit.skipped,
      ...(admit.deliveryId ? { deliveryId: admit.deliveryId } : {}),
    })
  }
  const deliveryId = admit
    ? admit.deliveryId
    : armed
      ? (
          await daemon.request<{ deliveryId: string }>("delivery.arm", {
            taskId,
            ...pinnedTab,
            promptHead: prompt,
            ...sender,
          })
        ).deliveryId
      : undefined
  return { claimId: admit?.claimId, deliveryId }
}

async function deliverSendPrompt(
  ctx: VerbContext,
  daemon: DaemonRpc,
  taskId: string,
  task: SerializedTask,
  tab: string | undefined,
  respawn: boolean | undefined,
  text: string,
  peer: boolean,
): Promise<Awaited<ReturnType<typeof ctx.runtime.deliverPrompt>>> {
  const given = await giveToHost(ctx, task, tab, text, peer)
  if (given) return given
  const alias = task.ptyAlias
  return ctx.runtime.deliverPrompt(
    daemon,
    {
      id: alias && tab === alias.tabId ? alias.taskId : taskId,
      worktreePath: taskCwd(task),
      kind: task.kind,
      vendor: task.vendor as VendorId | undefined,
      command: task.command,
      modelEffort: task.modelEffort,
      model: task.model,
      ...(task.profile ? { profile: task.profile } : {}),
      repo: task.repo,
      ...(task.extraRepos?.length || task.sharesWorkspaceOf ? { multiRepo: true } : {}),
      tab,
      respawn,
    },
    text,
  )
}

async function sendNow(ctx: VerbContext, rollback: ReplaceRollback): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const opts = parseSendOptions(ctx)
  const resolved = await resolveSendTarget(ctx, daemon, opts)
  const { taskId, task, prompt } = resolved
  let tab = resolved.tab
  let replacedTab: string | undefined
  if (opts.replace && tab) {
    const swapped = tab
    rollback.undo = await replaceDeadTab({ runtime: ctx.runtime, daemon }, task, swapped, opts.pick).catch((err) => {
      throw withUnsentPrompt(err, taskId, swapped, prompt)
    })
    replacedTab = tab
  }
  const alias = task.ptyAlias
  if (alias && tab === undefined) tab = alias.tabId
  if (tab && hostedKeyFor(taskId, tab, await ptyScopeOf(daemon, task)) === null) {
    throw new ApiError(`tab ${tab} on task ${taskId} belongs to a child task's conversation`, "TAB_NOT_FOUND", {
      taskId,
      tabId: tab,
      hint: "address the child itself with its own --task-id (`list` shows the lineage)",
      nextCommandArgs: ["api", "get-task", "--task-id", taskId],
    })
  }
  await whenReopened(daemon, taskId, tab)
  const woke = await wakeExitedBot(daemon, ctx.runtime, task, tab)
  const plain = ctx.args.bool("plain")
    ? prompt
    : modPrompt(await withPeerProvenance(daemon, taskId, prompt, quotesTranscript(opts)))
  const host = hostTakes(ctx, task, tab)
  const held = host === "card" ? null : await queueIfBusy(ctx, daemon, task, tab, plain)
  if (held) return held
  const target = await activityView(await readActivityRegistry(daemon), task, tab)
  const waiting = host ? null : await tabsAwaitingChoice(daemon, taskId, tab, target)
  if (waiting) {
    const [only, ...others] = waiting
    const option =
      only && others.length === 0 ? await ctx.runtime.menuOption(task, only).catch(() => undefined) : undefined
    throw awaitingChoiceError(taskId, waiting, option)
  }
  const owed = opts.reviewed ? undefined : await takeOwedGateAnswers(daemon, taskId, tab)
  const peer = !owed && !ctx.args.bool("plain") && plain.startsWith("[ROVE PEER]")
  const answered = owed ? `${owed.text}\n\n${plain}` : plain
  const { claimId, deliveryId } = await admitAndArmDelivery(ctx, daemon, taskId, tab, opts.respawn, prompt, task)
  const ask: AskDaemon = (name, payload) => daemon.request(name, payload)
  const news = await takeDocNote(ask, noteTarget(task, tab), prompt)
  const withAnswers = news?.text ? `${news.text}\n\n${answered}` : answered
  const text = deliveryId ? `${withAnswers}\n\n${deliveryFooter(deliveryId, roveApiInvocation())}` : withAnswers
  const settle = async (delivered: boolean, session?: string): Promise<void> => {
    if (claimId) await daemon.request("send.release", { claimId, delivered }).catch(() => {})
    const landedTab = session?.split("::")[1] ?? tab
    await recordSend(daemon, { taskId, tabId: landedTab, prompt, delivered, deliveryId })
    if (!deliveryId) return
    await daemon
      .request("delivery.settle", { deliveryId, delivered, ...(landedTab ? { tabId: landedTab } : {}) })
      .catch(() => {})
  }
  let delivered: Awaited<ReturnType<typeof ctx.runtime.deliverPrompt>>
  try {
    delivered = await deliverSendPrompt(ctx, daemon, taskId, task, tab, opts.respawn, text, peer)
  } catch (err) {
    const mayLand = mayHaveLanded(err)
    if (mayLand || refusedAtMenu(err)) rollback.undo = undefined
    if (!mayLand) await giveBackDocNote(ask, news)
    await settle(mayLand)
    if (owed && err instanceof ApiError && err.code === TYPED_NOT_SENT)
      await markGateAnswersDelivered(daemon, owed.gateIds)
    throw replacedTab ? withUnsentPrompt(err, taskId, replacedTab, prompt) : err
  }
  if (!delivered.delivered) {
    const mayLand = promptMayHaveLanded(delivered)
    if (mayLand) rollback.undo = undefined
    else await giveBackDocNote(ask, news)
    await settle(mayLand, mayLand ? delivered.session : undefined)
    const { failure } = delivered
    throw new ApiError(
      failure ? startFailureText(failure) : `prompt was not confirmed in ${taskId}'s engine (paste did not land)`,
      "NOT_DELIVERED",
      failure ? { taskId, failure } : undefined,
    )
  }
  await settle(true, delivered.session)
  if (owed) await markGateAnswersDelivered(daemon, owed.gateIds)
  return {
    ok: true,
    taskId,
    ...(opts.viaProject ? { newSession: true } : {}),
    ...(replacedTab ? { replacedTab } : {}),
    session: delivered.session,
    ...(deliveryId ? { deliveryId } : {}),
    started: delivered.started || woke,
    engineReady: delivered.engineReady,
    delivered: delivered.delivered,
    ...(delivered.bytes === undefined ? {} : { bytes: delivered.bytes }),
    ...(delivered.promptEcho ? { promptEcho: delivered.promptEcho } : {}),
    ...(delivered.reason ? { reason: delivered.reason } : {}),
    ...(delivered.respawned ? { respawned: true } : {}),
    ...(delivered.resumed ? { resumed: true } : {}),
    ...(delivered.newConversation ? { newConversation: true } : {}),
    ...(delivered.previousSessionId ? { previousSessionId: delivered.previousSessionId } : {}),
    ...(delivered.frozenTabs?.length ? { frozenTabs: delivered.frozenTabs } : {}),
    ...(target && TARGET_FAILED.has(target.state)
      ? { targetState: target.state, ...(target.detail ? { targetDetail: target.detail } : {}) }
      : {}),
  }
}

const TARGET_FAILED = new Set(["error", "dead"])

interface AdmitReply {
  readonly skipped?: SkipVerdict
  readonly claimId?: string
  readonly deliveryId?: string
}

async function dispatch(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const text = modPrompt(requirePromptText(ctx, "dispatch"))
  const tabId = ctx.args.str("tab")
  const self = await ownSession(daemon).catch(() => null)
  const reply = (await daemon.request("session.deliver", {
    taskId,
    text,
    ...(tabId !== undefined ? { tabId } : {}),
    source: "dispatcher",
    ...(self ? { fromTaskId: self.taskId, fromTabId: self.tabId } : {}),
  })) as { clients?: number; delivered?: boolean; reason?: string; layer?: string; tabId?: string } | undefined
  return {
    ok: true,
    taskId,
    ...(reply?.tabId !== undefined ? { tabId: reply.tabId } : tabId !== undefined ? { tabId } : {}),
    routed: "session.deliver",
    ...(reply?.delivered !== undefined ? { delivered: reply.delivered } : {}),
    ...(reply?.reason !== undefined ? { reason: reply.reason } : {}),
    ...(reply?.layer !== undefined ? { layer: reply.layer } : {}),
    ...(reply?.clients !== undefined ? { clients: reply.clients } : {}),
  }
}

export const DISPATCH_VERB: VerbSpec = {
  name: "dispatch",
  group: "drive",
  summary:
    'Route text into a task\'s live session. The dispatcher\'s messenger (docs/design/dispatcher.md); unlike `send`, it never starts an engine — it requires an already-hosted session. The daemon pastes into it and reports `delivered`; `delivered:false` with `reason:"busy"` means a human is mid-message, and `reason:"broadcast"` means no hosted session answered and the text went out on the session.deliver channel for a browser to pick up (unconfirmable; `clients: 0` proves it reached nobody).',
  flags: [
    F.taskId(true),
    F.prompt(true, "Text delivered into the task's engine session."),
    F.promptFile(),
    {
      name: "tab",
      type: "string",
      required: false,
      placeholder: "TAB",
      description: "Deliver into exactly this tab (e.g. tab-3) instead of the canonical engine tab.",
    },
  ],
  handler: dispatch,
}

export async function note(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.require("task-id")
  const text = ctx.args.require("text")
  return await daemon.request("note.file", { taskId, text })
}

export async function setActive(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const none = ctx.args.bool("none")
  const taskId = none ? null : ctx.args.require("task-id")
  await daemon.request("task.setActive", { taskId })
  return { ok: true, activeTaskId: taskId }
}
