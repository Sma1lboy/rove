import {
  BOT_TAB,
  NO_BOT_REPLY,
  noBotNotice,
  quietAfterReplyHint,
  sentFromHint,
} from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import { NOT_OWNER } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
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
  botSession(botId: string | null | undefined): Promise<string | null>
  notify(text: string): Promise<void>
  send(taskId: string, tab: string, prompt: string): Promise<void>
  taskRunning(taskId: string): Promise<boolean>
}

export interface LarkBridgeDeps {
  readonly ops: LarkOps
  readonly store: LarkStore
  readonly react: (messageId: string, emoji: string) => Promise<unknown>
  readonly reply: (messageId: string, text: string) => Promise<unknown>
  readonly log: (message: string) => void
  readonly sleep: (ms: number) => Promise<unknown>
  readonly now: () => number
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

export function eventPrompt(e: LarkEvent, tone: string, owner: boolean): string {
  const where = e.chat_type === "p2p" ? "DM" : `group ${e.chat_id}`
  return `[Lark] ${where} from ${e.sender_id}${owner ? "" : ` (${NOT_OWNER})`}\nmessage_id=${e.message_id} root_id=${e.root_id || e.message_id}\n\n${e.content ?? ""}\n\n${replyHint(e.message_id ?? "", tone)}`
}

const replyHint = (messageId: string, tone: string): string =>
  `${sentFromHint("Lark")} answer in the thread with \`lark-cli im +messages-reply --as bot --message-id ${messageId} --reply-in-thread --markdown "<reply>"\` (\`--text\` for logs or code, \`--image <path>\` / \`--file <path>\` for attachments). ${quietAfterReplyHint("Lark")} Rove already put an "OnIt" reaction on the message and adds "DONE" when your turn ends, so never send a "received" reply. Tone: ${tone})`

export function createLarkBridge(deps: LarkBridgeDeps, timings = DONE_TIMINGS) {
  let watching: Promise<void> | null = null
  let queue: Promise<void> = Promise.resolve()

  let warned = false

  async function deliver(e: LarkEvent, config: LarkConfig): Promise<{ taskId: string; prompt: string } | null> {
    const taskId = await deps.ops.botSession(config.bot)
    if (!taskId) return null
    const prompt = eventPrompt(e, config.tone, e.sender_id === config.ownerOpenId)
    await deps.ops.send(taskId, BOT_TAB, prompt)
    return { taskId, prompt }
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
    try {
      const sent = await deliver(e, config)
      if (!sent) {
        deps.log(`${id} not connected to a bot, told the sender`)
        void deps.reply(id, NO_BOT_REPLY)
        if (!warned) void deps.ops.notify(noBotNotice("Lark")).catch(() => {})
        warned = true
        return
      }
      warned = false
      void deps.react(id, "OnIt")
      const { taskId, prompt } = sent
      const owner = e.sender_id === config.ownerOpenId
      const name = owner ? config.ownerName : e.sender_id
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
