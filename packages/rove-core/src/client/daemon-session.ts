import type { ConversationLink } from "@sma1lboy/rove-core/engine/history/search/task-conversations.ts"
import type { TranscriptOrigin } from "@sma1lboy/rove-core/engine/history/task-transcript.ts"
import { connectIfRunning, connectOrStartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type {
  ChannelName,
  ChannelPayloads,
  DaemonRequestName,
  SerializedTask,
  SubscribeRole,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"

export interface DaemonRpc {
  request<T = unknown>(name: DaemonRequestName, payload?: unknown): Promise<T>
  subscribe(opts?: { channels?: readonly ChannelName[]; role?: SubscribeRole }): Promise<unknown>
  onChannel<C extends ChannelName>(channel: C, handler: (payload: ChannelPayloads[C]) => void): () => void
}

export async function taskRows<K extends keyof SerializedTask>(
  daemon: Pick<DaemonRpc, "request">,
  fields: readonly K[],
): Promise<Pick<SerializedTask, K>[]> {
  return (await daemon.request<{ tasks: Pick<SerializedTask, K>[] }>("task.list", { fields })).tasks
}

export async function taskPrompt(daemon: Pick<DaemonRpc, "request">, taskId: string): Promise<string | undefined> {
  return (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task.prompt
}

export function transcriptOrigin<T extends TranscriptOrigin & { readonly id: string; readonly hasPrompt?: true }>(
  daemon: Pick<DaemonRpc, "request">,
  task: T,
): T & TranscriptOrigin {
  return task.hasPrompt ? { ...task, loadPrompt: () => taskPrompt(daemon, task.id) } : task
}

const EVERY_TURN = 10_000

export async function conversationLinks(
  daemon: Pick<DaemonRpc, "request">,
  taskId?: string,
): Promise<readonly ConversationLink[]> {
  const asked = { conversations: true, limit: EVERY_TURN, ...(taskId ? { taskId } : {}) }
  return daemon.request<{ turns?: readonly ConversationLink[] }>("agentTurn.list", asked).then(
    (reply) => reply.turns ?? [],
    () => [],
  )
}

export interface DaemonSession {
  readonly client: RoveDaemonClient
  close(): void
}

export interface DaemonSessionOptions {
  readonly mode?: "start" | "require-running"
}

export async function openDaemonSession(opts?: { readonly mode?: "start" }): Promise<DaemonSession>
export async function openDaemonSession(opts: DaemonSessionOptions): Promise<DaemonSession | null>
export async function openDaemonSession(opts: DaemonSessionOptions = {}): Promise<DaemonSession | null> {
  const client = opts.mode === "require-running" ? await connectIfRunning() : await connectOrStartDaemon()
  if (!client) return null
  return { client, close: () => client.close() }
}

export async function resolveActiveTaskId(client: DaemonRpc): Promise<string | null> {
  let activeId: string | null = null
  const off = client.onChannel("active-task", (payload) => {
    activeId = payload.taskId
  })
  try {
    await client.subscribe({ channels: ["active-task"] })
  } finally {
    off()
  }
  return activeId
}
