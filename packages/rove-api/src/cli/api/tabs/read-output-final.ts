import { type BotReact, readReactions, withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { type ReadOutputEnvelope, clipStrings } from "./read-output-page.ts"

const MAX_PAGES = 10

export interface FinalMessage {
  readonly index: number
  readonly at: string
  readonly text: string
}

function lastSaid(messages: readonly unknown[], bot: boolean): FinalMessage | null {
  for (const message of [...messages].reverse() as (Message & { readonly index: number })[]) {
    if (message.role !== "assistant") continue
    const raw = message.blocks.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n")
    const text = bot ? withoutReactions(raw) : raw
    if (text.trim()) return { index: message.index, at: message.timestamp, text: clipStrings(text) as string }
  }
  return null
}

function liftFrom(message: Message): Message {
  if (message.role !== "assistant") return message
  const reacts: BotReact[] = []
  const blocks = message.blocks.flatMap((block): Message["blocks"][number][] => {
    if (block.type !== "text") return [block]
    const read = readReactions(block.text)
    reacts.push(...read.reacts)
    if (read.text === block.text) return [block]
    return read.text.trim() === "" ? [] : [{ ...block, text: read.text }]
  })
  return blocks.some((block, i) => block !== message.blocks[i]) || blocks.length < message.blocks.length
    ? { ...message, blocks, reacts }
    : message
}

export function liftReactions(read: ReadOutputEnvelope): ReadOutputEnvelope {
  const { history } = read
  return history
    ? { ...read, history: { ...history, messages: (history.messages as readonly Message[]).map(liftFrom) } }
    : read
}

export async function readFinalMessage(
  newest: ReadOutputEnvelope,
  older: (cursor: string) => Promise<ReadOutputEnvelope>,
  { bot = false }: { bot?: boolean } = {},
): Promise<FinalMessage | null> {
  let page = newest
  for (let n = 1; ; n++) {
    const found = lastSaid(page.history?.messages ?? [], bot)
    if (found || !page.olderCursor || n >= MAX_PAGES) return found
    page = await older(page.olderCursor)
  }
}

const TURN_PAGES = 3

export interface Answered {
  readonly at: string
  readonly questions: readonly string[]
  readonly answer: string
}

function asked(input: unknown): string[] {
  const list = (input as { questions?: unknown } | null)?.questions
  return Array.isArray(list) ? list.flatMap((q) => (typeof q?.question === "string" ? [q.question] : [])) : []
}

export async function readAnswered(
  newest: ReadOutputEnvelope,
  older: (cursor: string) => Promise<ReadOutputEnvelope>,
): Promise<Answered[]> {
  const pageOf = (read: ReadOutputEnvelope) => (read.history?.messages ?? []) as readonly Message[]
  const prompted = (message: Message) => message.role === "user" && message.blocks.some(({ type }) => type === "text")
  let page = newest
  let messages = pageOf(page)
  for (let n = 1; n < TURN_PAGES && page.olderCursor && !messages.some(prompted); n++) {
    page = await older(page.olderCursor)
    messages = [...pageOf(page), ...messages]
  }
  const open = new Map<string, readonly string[]>()
  const answered: Answered[] = []
  for (const message of messages)
    for (const block of message.blocks) {
      if (block.type === "tool_call" && asked(block.input).length > 0) open.set(block.callId, asked(block.input))
      if (block.type !== "tool_result" || block.isError) continue
      const questions = open.get(block.callId)
      if (questions) answered.push(clipStrings({ at: message.timestamp, questions, answer: block.output }) as Answered)
    }
  return answered
}
