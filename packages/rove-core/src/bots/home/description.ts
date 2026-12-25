import { type DotLook, dotLook } from "../../lib/pure/display/status-dots.ts"

export const DESCRIPTION_MAX = 60

export type DescriptionSource = "auto" | "manual"

export interface BotDescription {
  readonly description: string
  readonly descriptionSource: DescriptionSource
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
export const descriptionLength = (text: string): number => [...graphemes.segment(text)].length

export const oneLine = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()

export function fitDescription(text: string): string {
  const parts = [...graphemes.segment(text)]
  if (parts.length <= DESCRIPTION_MAX) return text
  const cut = text.slice(0, parts[DESCRIPTION_MAX - 1]?.index)
  const word = /^[\s\S]*(?=\s\S*$)/.exec(cut)?.[0]
  return `${(word && word.length > cut.length * 0.6 ? word : cut).replace(/[\s,;:，、；：]+$/u, "")}…`
}

export type BotState = Exclude<DotLook, "done">

export function botState(status: Parameters<typeof dotLook>[0], asks = 0): BotState {
  if (asks > 0) return "waiting"
  const look = dotLook(status)
  return look === "done" ? "idle" : look
}

export function savedDescription(raw: { description?: unknown; descriptionSource?: unknown }): Partial<BotDescription> {
  const description = typeof raw.description === "string" ? fitDescription(oneLine(raw.description)) : ""
  return description ? { description, descriptionSource: raw.descriptionSource === "manual" ? "manual" : "auto" } : {}
}

export function withDescription<T extends Partial<BotDescription>>(bot: T, next: BotDescription | null | undefined): T {
  if (next === undefined) return bot
  if (next === null) {
    const { description: _d, descriptionSource: _s, ...rest } = bot
    return rest as T
  }
  return next.descriptionSource === "auto" && bot.descriptionSource === "manual" ? bot : { ...bot, ...next }
}
