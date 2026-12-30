export const BOT_REACTIONS = ["👌", "👍", "❤️", "😂", "🎉", "👀", "🤔", "🙏", "😢", "💪"] as const
export type BotReaction = (typeof BOT_REACTIONS)[number]

export interface BotReact {
  readonly emoji: BotReaction
  readonly quote?: string
}

const MARK = "[react"
const CLOSED = /^\s*\[react\b([^\]\n]*)\](?!\()[ \t]*(?:\r?\n)*/
const UNCLOSED = /^\s*\[react\b[ \t]*[^\s\]"“”]*[ \t]*/
const BODY = /^[ \t]*([^\s"“”]+)(?:[ \t]+["“]([^\n]*?)["”])?[ \t]*$/
const bare = (emoji: string): string => emoji.replaceAll("\uFE0F", "")

export function readReactions(text: string): { readonly reacts: readonly BotReact[]; readonly text: string } {
  const reacts: BotReact[] = []
  let rest = text
  for (let hit = CLOSED.exec(rest); hit; hit = CLOSED.exec(rest)) {
    const body = BODY.exec(hit[1] ?? "")
    const emoji = BOT_REACTIONS.find((known) => bare(known) === bare(body?.[1] ?? ""))
    const quote = body?.[2]?.trim()
    if (emoji) reacts.push(quote ? { emoji, quote } : { emoji })
    rest = rest.slice(hit[0].length)
  }
  const cut = /^\s*\[react\b(?![^\n]*\]\()/.test(rest) ? UNCLOSED.exec(rest) : null
  return { reacts, text: cut ? rest.slice(cut[0].length) : rest }
}

export const withoutReactions = (text: string): string => readReactions(text).text

export function keepReactions(earlier: string, text: string): string {
  const lines = earlier.slice(0, earlier.length - withoutReactions(earlier).length).trim()
  return lines ? `${lines}\n${text}` : text
}

export function reactsOnly(text: string): boolean {
  const read = readReactions(text)
  return read.text !== text && read.text.trim() === ""
}

export function reactionComing(streamed: string): boolean {
  let rest = streamed
  for (let hit = CLOSED.exec(rest); hit; hit = CLOSED.exec(rest)) rest = rest.slice(hit[0].length)
  const head = rest.trimStart()
  if (head === "") return true
  if (head.includes("\n")) return false
  if (head.length < MARK.length) return MARK.startsWith(head)
  return /^\[react\b/.test(head) && !head.includes("]")
}

export interface ReactionGate {
  push(delta: string): string
  reacts(): readonly BotReact[]
  end(): string
}

export function reactionGate(): ReactionGate {
  let held = ""
  let open = false
  return {
    push(delta) {
      if (open) return delta
      held += delta
      if (reactionComing(held)) return ""
      open = true
      return withoutReactions(held)
    },
    reacts: () => readReactions(held).reacts,
    end() {
      const rest = open ? "" : withoutReactions(held)
      held = ""
      open = false
      return rest
    },
  }
}

export interface ReactEntry {
  readonly index: number
  readonly asks?: "owner" | "other"
  readonly text?: string
  readonly reacts?: readonly BotReact[]
}

export function landReactions(entries: readonly ReactEntry[]): Map<number, BotReaction> {
  const landed = new Map<number, BotReaction>()
  const owners: { index: number; text: string }[] = []
  let newest: number | undefined
  for (const entry of entries) {
    if (entry.asks === "owner") owners.push({ index: entry.index, text: (entry.text ?? "").toLowerCase() })
    if (entry.asks) newest = entry.asks === "owner" ? entry.index : undefined
    for (const react of entry.reacts ?? []) {
      const quote = react.quote?.toLowerCase()
      const to = quote ? owners.filter((owner) => owner.text.includes(quote)).at(-1)?.index : newest
      if (to !== undefined) landed.set(to, react.emoji)
    }
  }
  return landed
}
