import { markdownAsPlain } from "../../lib/pure/display/markdown-plain.ts"
import { readBotFile } from "../bot-files.ts"
import { soulPurpose } from "../roles.ts"
import type { BotRecord } from "../store.ts"
import { type BotDescription, fitDescription, oneLine } from "./description.ts"

const SENTENCE = /^.+?(?:[。！？]|[.!?](?=\s|$))/u

export function purposeLine(soul: string): string {
  const text = soulPurpose(soul)?.text ?? ""
  const first = markdownAsPlain(text, 2000)
    .split("\n")
    .map((line) => oneLine(line).replace(/^(?:[-*•]|\d+[.)])\s+/, ""))
    .find(Boolean)
  return first ? fitDescription((SENTENCE.exec(first)?.[0] ?? first).replace(/[。.]$/u, "")) : ""
}

export function describeBot(bot: BotRecord, homeDir?: string): Partial<BotDescription> {
  if (bot.description) return { description: bot.description, descriptionSource: bot.descriptionSource ?? "auto" }
  let soul = ""
  try {
    soul = readBotFile(bot.id, "SOUL.md", homeDir)
  } catch {}
  const description = purposeLine(soul)
  return description ? { description, descriptionSource: "auto" } : {}
}
