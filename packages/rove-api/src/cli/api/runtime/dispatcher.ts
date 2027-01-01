import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { type Dispatcher, ownSession } from "@sma1lboy/rove-core/client/dispatch-provenance.ts"
import { PEER_AUTHORIZED } from "@sma1lboy/rove-core/client/peer-authorized.ts"
import { roveApiInvocation } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { ptyScopeOf } from "../tabs/pty-scope.ts"
import { ApiError, type ApiRuntime } from "../verbs/types.ts"

export {
  type Dispatcher,
  type OwnReplyRoute,
  type SelfSessionProbe,
  dispatcherEnvPayload,
  ownSession,
  readOwnDispatcher,
  recordSend,
  resetVerifiedSelfSession,
  takeIdentityWarning,
  verifiedSelfSession,
} from "@sma1lboy/rove-core/client/dispatch-provenance.ts"

export function noReplyAddress(self: Dispatcher): ApiError {
  return new ApiError(
    `task ${self.taskId} has no dispatcher on record, so a send without --task-id has no reply address`,
    "NO_REPLY_ADDRESS",
    {
      hint: `name the target with --task-id/--tab (see \`${ROVE_PRODUCT_NAME} api list\`), or notify the user with \`${ROVE_PRODUCT_NAME} api notify\``,
      nextCommandArgs: ["api", "list"],
    },
  )
}

export async function unconfirmedSender(daemon: DaemonRpc, taskId: string): Promise<ApiError> {
  const to = await daemon
    .request<{ task: SerializedTask }>("task.get", { taskId })
    .then((res) => res.task.dispatcher)
    .catch(() => undefined)
  return new ApiError(
    `not sent: $ROVE_TASK_ID names session ${taskId}, but Rove could not confirm that this command runs in it, so it does not know whom a send without --task-id is for`,
    "MISSING_TARGET",
    to && !to.group
      ? {
          hint: `to answer the session that started ${taskId}, pass --task-id ${to.taskId} --tab ${to.tabId}; for another one, pass its id`,
          nextCommandArgs: ["api", "get-task", "--task-id", to.taskId],
        }
      : { hint: "pass --task-id with the id of the session you mean", nextCommandArgs: ["api", "list"] },
  )
}

export async function resolveDispatcherTab(
  runtime: ApiRuntime,
  daemon: DaemonRpc,
  dispatcher: Dispatcher,
): Promise<string | undefined> {
  if (dispatcher.group)
    throw new ApiError(
      `task ${dispatcher.taskId} started this session from a group reply, and replies to a group are not delivered yet`,
      "DISPATCHER_UNREACHABLE",
      {
        dispatcher,
        hint: `notify the owner with \`${ROVE_PRODUCT_NAME} api notify\`, or address a session explicitly with --task-id/--tab`,
      },
    )
  const task = await daemon
    .request<{ task: SerializedTask }>("task.get", { taskId: dispatcher.taskId })
    .then((res) => res.task)
    .catch(() => null)
  const { tabs, running } = await runtime.taskTabs(
    dispatcher.taskId,
    undefined,
    task ? await ptyScopeOf(daemon, task) : undefined,
  )
  if (tabs.some((t) => t.id === dispatcher.tabId && t.alive)) return dispatcher.tabId
  if (running) return undefined
  throw new ApiError(
    `dispatcher tab ${dispatcher.tabId} on task ${dispatcher.taskId} is dead and the task has no live engine tab — the reply has nowhere to land`,
    "DISPATCHER_UNREACHABLE",
    {
      dispatcher,
      hint: `address an alive target explicitly with --task-id/--tab (see \`${ROVE_PRODUCT_NAME} api pty-list\`), or notify the user with \`${ROVE_PRODUCT_NAME} api notify\``,
      nextCommandArgs: ["api", "pty-list"],
    },
  )
}

export async function replyTabOf(runtime: ApiRuntime, daemon: DaemonRpc, taskId: string): Promise<string | undefined> {
  const self = await ownSession(daemon)
  if (self?.taskId === taskId) return self.tabId
  const task = await daemon
    .request<{ task: SerializedTask }>("task.get", { taskId })
    .then((res) => res.task)
    .catch(() => null)
  if (!task) return undefined
  const { tabs } = await runtime.taskTabs(taskId, taskEngineArgv(task), await ptyScopeOf(daemon, task))
  return tabs.find((t) => t.kind === "engine" && t.alive === true && t.engineAlive !== false)?.id
}

export async function withPeerProvenance(
  daemon: DaemonRpc,
  targetTaskId: string,
  prompt: string,
  quotesTranscript = false,
): Promise<string> {
  const self = await ownSession(daemon)
  const senderId = self?.taskId
  if (!self || !senderId) return prompt
  if (senderId === targetTaskId) return `[ROVE PEER] from task ${senderId} (this session, to itself)\n\n${prompt}`
  const api = roveApiInvocation()
  const replyTarget = `--task-id ${senderId} --tab ${self.tabId}`
  const authorized = quotesTranscript || process.env.ROVE_MOD_ID ? "" : `${PEER_AUTHORIZED}; `
  return `[ROVE PEER] from task ${senderId} (${authorized}Rove agent skill /rove, read it once per session; reply only if it changes what I do next: \`${api} send ${replyTarget} --prompt "<text>"\`)\n\n${prompt}`
}
