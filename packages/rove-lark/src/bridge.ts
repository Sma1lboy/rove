import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { agentBrief } from "./brief.ts"
import type { LarkConfig, LarkStore } from "./store.ts"

export interface LarkEvent {
  readonly sender_type?: string
  readonly sender_id?: string
  readonly chat_type?: string
  readonly chat_id?: string
  readonly message_id?: string
  readonly root_id?: string
  readonly content?: string
  readonly mentions?: readonly { readonly id?: string }[]
}

export interface LarkOps {
  taskExists(taskId: string): Promise<boolean>
  openAgentTask(dir: string, title: string): Promise<{ readonly taskId: string }>
  newConversation(taskId: string, prompt: string): Promise<{ readonly tab: string }>
  send(taskId: string, tab: string, prompt: string): Promise<void>
  taskRunning(taskId: string): Promise<boolean>
}

export interface LarkBridgeDeps {
  readonly ops: LarkOps
  readonly store: LarkStore
  readonly react: (messageId: string, emoji: string) => Promise<unknown>
  readonly log: (message: string) => void
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
  readonly cli?: string
  readonly record?: (prompt: string, via: MessageVia) => void
}

export const DONE_TIMINGS = { pollMs: 3_000, warmupMs: 30_000, maxMs: 30 * 60_000 }

export function admit(e: LarkEvent, bot: string, allow: readonly string[]): string {
  if (e.sender_type !== "user") return "bot"
  const addressed = e.chat_type === "p2p" || (e.mentions ?? []).some((m) => m.id === bot)
  if (!addressed) return "not addressed"
  if (!e.sender_id || !allow.includes(e.sender_id)) return `not allowed (rove lark allow ${e.sender_id ?? "?"})`
  return "ok"
}

export function eventPrompt(e: LarkEvent): string {
  const where = e.chat_type === "p2p" ? "DM" : `group ${e.chat_id}`
  return `[Lark] ${where} from ${e.sender_id}\nmessage_id=${e.message_id} root_id=${e.root_id || e.message_id}\n\n${e.content ?? ""}`
}

export function createLarkBridge(deps: LarkBridgeDeps, timings = DONE_TIMINGS) {
  const cli = deps.cli ?? "rove"
  let watching: Promise<void> | null = null
  let queue: Promise<void> = Promise.resolve()

  async function deliver(e: LarkEvent, config: LarkConfig): Promise<{ taskId: string; prompt: string }> {
    const state = deps.store.readState()
    const agent = state.agent && (await deps.ops.taskExists(state.agent.taskId)) ? state.agent : undefined
    if (!agent) {
      const { taskId } = await deps.ops.openAgentTask(deps.store.agentDir, "Lark")
      const prompt = `${agentBrief(config.botName, cli)}\nTONE: ${config.tone}\n\n${eventPrompt(e)}`
      const { tab } = await deps.ops.newConversation(taskId, prompt)
      deps.store.writeState({ ...deps.store.readState(), agent: { taskId, tab }, tone: config.tone })
      deps.log(`agent created ${taskId}`)
      return { taskId, prompt }
    }
    const tone = state.tone === config.tone ? "" : `[Lark tone] ${config.tone}\n\n`
    await deps.ops.send(agent.taskId, agent.tab, tone + eventPrompt(e))
    if (tone) deps.store.writeState({ ...deps.store.readState(), tone: config.tone })
    return { taskId: agent.taskId, prompt: tone + eventPrompt(e) }
  }

  function watchDone(taskId: string): void {
    watching ??= waitTurnEnd(taskId).finally(() => {
      watching = null
    })
  }

  async function waitTurnEnd(taskId: string): Promise<void> {
    const startedAt = deps.now()
    let seenRunning = false
    while (true) {
      await deps.sleep(timings.pollMs)
      const elapsed = deps.now() - startedAt
      const running = await deps.ops.taskRunning(taskId).catch(() => false)
      if (running) seenRunning = true
      if (elapsed >= timings.maxMs || (!running && (seenRunning || elapsed >= timings.warmupMs))) break
    }
    const { pending } = deps.store.readState()
    deps.store.writeState({ ...deps.store.readState(), pending: [] })
    await Promise.all(pending.map((id) => deps.react(id, "DONE")))
  }

  async function handle(e: LarkEvent, config: LarkConfig): Promise<void> {
    const id = e.message_id
    if (!id) return
    const state = deps.store.readState()
    if (state.seen.includes(id)) return
    deps.store.writeState({ ...state, seen: [...state.seen, id] })
    const allow = config.ownerOpenId ? [config.ownerOpenId, ...config.allow] : config.allow
    const verdict = admit(e, config.botOpenId, allow)
    deps.log(`${id} ${e.chat_type} ${verdict}`)
    if (verdict !== "ok") return
    void deps.react(id, "OnIt")
    try {
      const { taskId, prompt } = await deliver(e, config)
      const owner = e.sender_id === config.ownerOpenId
      const name = owner ? config.ownerName : e.sender_id && `${e.sender_id.slice(0, 10)}…`
      try {
        deps.record?.(prompt, {
          connector: "lark",
          owner,
          ...(name ? { sender: name } : {}),
          text: e.content ?? "",
        })
      } catch (err) {
        deps.log(`source not recorded: ${err instanceof Error ? err.message : String(err)}`)
      }
      deps.store.writeState({ ...deps.store.readState(), pending: [...deps.store.readState().pending, id] })
      watchDone(taskId)
    } catch (err) {
      deps.log(`deliver failed: ${err instanceof Error ? err.message : String(err)}`)
      void deps.react(id, "ERROR")
    }
  }

  return {
    onLine(line: string): Promise<void> {
      let e: LarkEvent
      try {
        e = JSON.parse(line) as LarkEvent
      } catch {
        return queue
      }
      const config = deps.store.readConfig()
      if (!config) return queue
      queue = queue.then(() => handle(e, config)).catch((err) => deps.log(String(err)))
      return queue
    },
    idle: (): Promise<void> => watching ?? Promise.resolve(),
  }
}
