export const BOT_REACTIONS = ["👌", "👍", "❤️", "😂", "🎉", "👀", "🤔", "🙏", "😢", "💪"] as const
export type BotReaction = (typeof BOT_REACTIONS)[number]

export interface BotReact {
  readonly emoji: BotReaction | ""
  readonly quote?: string
  readonly to?: string
}

const ID = "[a-z][0-9][a-z]"
const TAG = new RegExp(`^\\s*<rove-message id="(${ID})"\\s*/>[ \\t]*\\r?\\n?`)
const TAG_LINE = new RegExp(`^[ \\t]*<rove-message id="(${ID})"\\s*/>[ \\t]*$(?:\\r?\\n)?`, "m")
const LETTERS = "abcdefghjkmnpqrstuvwxyz"
const DIGITS = "23456789"
const pick = (from: string): string => from[Math.floor(Math.random() * from.length)] as string

export const newMessageId = (): string => pick(LETTERS) + pick(DIGITS) + pick(LETTERS)
export const tagMessage = (id: string, text: string): string => `<rove-message id="${id}"/>\n${text}`
export const messageTag = (text: string): string | undefined => TAG.exec(text)?.[1]
export const withoutTags = (text: string): string =>
  text.replace(new RegExp(`<rove-message id="${ID}"\\s*/>\\n?`, "g"), "")
export const withoutTag = (text: string): string => text.replace(TAG, "")

export function splitTagged(text: string): { tag?: string; text: string }[] {
  const opening = messageTag(text)
  const [before = "", ...rest] = withoutTag(text).split(TAG_LINE)
  const parts: { tag?: string; text: string }[] = [{ ...(opening && { tag: opening }), text: before }]
  for (let i = 0; i < rest.length; i += 2) parts.push({ tag: rest[i], text: rest[i + 1] ?? "" })
  return parts
    .map((part, i) => (i < parts.length - 1 ? { ...part, text: part.text.replace(/\r?\n$/, "") } : part))
    .filter((part) => part.tag || part.text || parts.length === 1)
}

const STARTS = ["[react", "<rove-message"]
const LINE = /^[ \t]*(?:\[react\b([^\]\n]*)\](?!\()|<rove-message\b[^>\n]*>)[ \t]*/
const OPEN = new RegExp(
  `^[ \\t]*(?:\\[react\\b(?![^\\n]*\\]\\()([ \\t]*[^\\s\\]"“”]*)[ \\t]*(?:${ID}(?![a-z0-9])[ \\t]*)?|<rove-message\\b[ \\t]*(?:id="?${ID}"?)?[ \\t]*)`,
)
const FENCE = /^[ \t]*(```|~~~)/
const BODY = /^[ \t]*([^\s"“”]+)(?:[ \t]+["“]([^\n]*?)["”]|[ \t]+(?:id=|#)?([^\s"“”]+))?[ \t]*$/
const EMOJI = /^\s*(?:none(?=\s|$)|\p{Extended_Pictographic})/u
const TAKE_BACK = "none"
const bare = (emoji: string): string => emoji.replaceAll("\uFE0F", "")

function reactOf(body: string): BotReact | null {
  const [, word = "", quoted, plain] = BODY.exec(body) ?? []
  const emoji = word === TAKE_BACK ? "" : BOT_REACTIONS.find((known) => bare(known) === bare(word))
  if (emoji === undefined) return null
  const to = plain ?? (quoted && new RegExp(`^${ID}$`, "i").test(quoted.trim()) ? quoted.trim() : undefined)
  if (to) return { emoji, to: to.toLowerCase() }
  const quote = quoted?.trim()
  return quote ? { emoji, quote } : { emoji }
}

const isMark = (body: string | undefined, top: boolean): boolean => body === undefined || top || EMOJI.test(body)

const undecided = (line: string): boolean => {
  const head = line.trimStart()
  if (/[\]>]/.test(head)) return false
  return STARTS.some((start) => start.startsWith(head) || head.startsWith(start))
}

export interface ReplyRead {
  readonly reacts: readonly BotReact[]
  readonly text: string
  readonly marks: readonly string[]
}

export function readReactions(source: string, streaming = false): ReplyRead {
  const reacts: BotReact[] = []
  const marks: string[] = []
  if (!streaming && !STARTS.some((start) => source.includes(start))) return { reacts, text: source, marks }
  let text = ""
  let fence = ""
  for (const line of source.split(/(?<=\n)/)) {
    const mark = FENCE.exec(line)?.[1] ?? ""
    if (mark && (!fence || fence === mark)) fence = fence ? "" : mark
    if (fence || mark) {
      text += line
      continue
    }
    const top = text.trim() === ""
    let rest = line
    for (let hit = LINE.exec(rest); hit && isMark(hit[1], top); hit = LINE.exec(rest)) {
      rest = rest.slice(hit[0].length)
      if (hit[1] === undefined) continue
      marks.push(hit[0].trim())
      const react = reactOf(hit[1])
      if (react) reacts.push(react)
    }
    if (streaming && !line.endsWith("\n") && undecided(rest)) rest = ""
    else {
      const open = LINE.test(rest) ? null : OPEN.exec(rest)
      if (open && isMark(open[1], top)) rest = rest.slice(open[0].length)
    }
    const cut = rest.length < line.length
    if (cut && top) text = ""
    const blank = rest.trim() === ""
    if (!(blank && (cut || (top && marks.length > 0)))) text += rest
  }
  return { reacts, text: streaming && text.trim() === "" ? "" : text, marks }
}

export const withoutReactions = (text: string): string => readReactions(text).text

export function keepReactions(earlier: string, text: string): string {
  const { marks } = readReactions(earlier)
  return marks.length > 0 ? `${marks.join("\n")}\n${text}` : text
}

export function reactsOnly(text: string): boolean {
  const read = readReactions(text)
  return read.marks.length > 0 && read.text.trim() === ""
}

export interface ReactionGate {
  push(delta: string): string
  reacts(): readonly BotReact[]
  end(): string
}

export function reactionGate(): ReactionGate {
  let heard = ""
  let shown = 0
  let read = readReactions("")
  const more = (streaming: boolean): string => {
    read = readReactions(heard, streaming)
    const fresh = read.text.slice(shown)
    shown = Math.max(shown, read.text.length)
    return fresh
  }
  return {
    push(delta) {
      heard += delta
      return more(true)
    },
    reacts: () => read.reacts,
    end() {
      const rest = more(false)
      heard = ""
      shown = 0
      read = readReactions("")
      return rest
    },
  }
}

export interface ReactEntry {
  readonly index: number
  readonly asks?: "owner" | "other"
  readonly text?: string
  readonly tag?: string
  readonly said?: boolean
  readonly reacts?: readonly BotReact[]
}

export function landReactions(entries: readonly ReactEntry[]): Map<number, BotReaction> {
  const landed = new Map<number, BotReaction>()
  const owners: { index: number; text: string; tag?: string }[] = []
  let started: number | undefined
  let answered = true
  for (const entry of entries) {
    if (entry.asks === "owner")
      owners.push({ index: entry.index, text: (entry.text ?? "").toLowerCase(), tag: entry.tag })
    if (entry.asks === "other") started = undefined
    else if (entry.asks && (answered || started === undefined || !entry.tag)) started = entry.index
    if (entry.asks) answered = false
    for (const react of entry.reacts ?? []) {
      const quote = react.quote?.toLowerCase()
      const to = react.to
        ? owners.filter((owner) => owner.tag === react.to).at(-1)?.index
        : quote
          ? owners.filter((owner) => owner.text.includes(quote)).at(-1)?.index
          : started
      if (to === undefined) continue
      if (react.emoji) landed.set(to, react.emoji)
      else landed.delete(to)
    }
    if (entry.said || entry.reacts?.length) answered = true
  }
  return landed
}
