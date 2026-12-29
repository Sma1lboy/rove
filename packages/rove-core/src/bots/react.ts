export const BOT_REACTIONS = ["👌", "👍", "❤️", "😂", "🎉", "👀", "🤔", "🙏", "😢", "💪"] as const
export type BotReaction = (typeof BOT_REACTIONS)[number]

export interface BotReact {
  readonly emoji: BotReaction
  readonly quote?: string
}

const OPENS = "[react "
const LINE = /^\s*\[react ([^\s\]"“”]+)(?:[ \t]+["“]([^\n]*?)["”])?[ \t]*\][ \t]*(?:\r?\n|$)/
const bare = (emoji: string): string => emoji.replaceAll("\uFE0F", "")

export function readReactions(text: string): { readonly reacts: readonly BotReact[]; readonly text: string } {
  const reacts: BotReact[] = []
  let rest = text
  for (let hit = LINE.exec(rest); hit; hit = LINE.exec(rest)) {
    const emoji = BOT_REACTIONS.find((known) => bare(known) === bare(hit?.[1] ?? ""))
    const quote = hit[2]?.trim()
    if (emoji) reacts.push(quote ? { emoji, quote } : { emoji })
    rest = rest.slice(hit[0].length)
  }
  return { reacts, text: rest }
}

export const withoutReactions = (text: string): string => readReactions(text).text

export function reactionComing(streamed: string): boolean {
  const last = withoutReactions(streamed).trimStart()
  if (last === "" || last.includes("\n")) return false
  return last.length < OPENS.length ? OPENS.startsWith(last) : last.startsWith(OPENS)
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
