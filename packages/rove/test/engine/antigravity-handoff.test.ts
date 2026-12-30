import { withoutHandoffs, wrapHandoff } from "@sma1lboy/rove-core/bots/chat-handoff.ts"
import {
  antigravityHistoryReader,
  antigravityTranscriptPath,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { expect, it } from "vitest"

const ID = "00000000-1111-2222-3333-444444444444"
const stored = (typed: string): string =>
  `<USER_REQUEST>\n${wrapHandoff(ID, "This chat came back to Antigravity.\nEarlier turns follow.", typed)}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>`
const cut = (content: string): string =>
  content.replace(/Earlier turns[\s\S]*<\/rove-handoff id="[^"]+">/, "Ear\n<truncated 2417 bytes>\n")
const line = (content: string) => JSON.stringify({ type: "USER_INPUT", created_at: "t", content })

const bubbles = async (typed: string, full: boolean): Promise<string[]> => {
  const short = antigravityTranscriptPath("c")
  const files = new Map([[short, line(cut(stored(typed)))]])
  if (full) files.set(short.replace(/\.jsonl$/, "_full.jsonl"), line(stored(typed)))
  const messages = await antigravityHistoryReader(async (file) => files.get(file) ?? "").readHistory("c")
  return withoutHandoffs(messages).flatMap((m) => m.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])))
}

it("leaves only what was typed after a handoff agy cut in its short transcript", async () => {
  expect(await bubbles("Track it in Issues.", true)).toEqual(["Track it in Issues."])
  expect(await bubbles("", true)).toEqual([])
  expect(await bubbles("Track it in Issues.", false)).toEqual(["Track it in Issues."])
  expect(await bubbles("", false)).toEqual([])
})
