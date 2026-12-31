import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { publicMessages } from "@sma1lboy/rove-core/bots/group-public.ts"
import { answerGroup, preview } from "@sma1lboy/rove-core/bots/group-run.ts"
import { searchGroup } from "@sma1lboy/rove-core/bots/group-search.ts"
import {
  type StartedTurn,
  groupGlance,
  postBotMessage,
  postGroup,
  readGroup,
  readMessage,
  readTurn,
  saveGroup,
} from "@sma1lboy/rove-core/bots/group-store.ts"
import { groupMembers } from "@sma1lboy/rove-core/bots/group.ts"
import { createBot } from "@sma1lboy/rove-core/bots/store.ts"
import { keepReactions, readReactions } from "@sma1lboy/rove-core/cards/react.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const before = process.env.ROVE_HOME_DIR
let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-group-react-"))
  process.env.ROVE_HOME_DIR = home
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = before
})

const members = () =>
  groupMembers(["Rivet", "Scout"].map((name) => ({ id: createBot({ name }).id, taskId: `T-${name}`, name })))

async function say(id: string, text: string, replies: Record<string, string>): Promise<number> {
  const started = postGroup(id, readGroup(id).updated, { text }) as StartedTurn
  await answerGroup(
    started,
    async (m) => ({ id: m.id, name: m.name }) as never,
    async (_group, bot, _input, opts) =>
      opts.judge ? '{"speak":false,"why":"covered","fit":0,"ask":false}' : (replies[bot.id] ?? ""),
  )
  return started.turn.seq
}

describe("a reaction in a group", () => {
  it("stays in the stored reply and never reaches the preview, public text or search", async () => {
    const { id } = saveGroup("crew", members())
    const seq = await say(id, "@Rivet @Scout we shipped it", {
      rivet: "[react 🎉]\nnice work",
      scout: '[react 😂 "shipped"]',
    })
    const turn = readTurn(id, seq)
    expect(turn.replies.map((r) => [r.state, r.text])).toEqual(
      expect.arrayContaining([
        ["done", "[react 🎉]\nnice work"],
        ["done", '[react 😂 "shipped"]'],
      ]),
    )
    expect(groupGlance(readGroup(id))).toMatchObject({ last: "nice work", lastBy: "Rivet" })
    expect(publicMessages(turn).map((m) => m.text)).toEqual(["@Rivet @Scout we shipped it", "nice work"])
    expect(searchGroup(id, "react").hits).toEqual([])
    expect(searchGroup(id, "nice").hits.map((h) => h.text)).toEqual(["nice work"])
    const ref = `${seq}.${turn.replies.find((r) => r.text?.endsWith("nice work"))?.id}`
    expect(readMessage(id, ref)).toMatchObject({ text: "nice work", quote: { excerpt: "nice work" } })
  })

  it("keeps the last words as the preview when the newest message is only a marker", async () => {
    const [rivet, scout] = members() as ReturnType<typeof members>
    const { id } = saveGroup("crew", [rivet!, scout!])
    await say(id, "@Rivet status?", { rivet: "all green" })
    const posted = postBotMessage(id, "[react 👌]", { author: scout! })
    expect(groupGlance(readGroup(id))).toMatchObject({ last: "all green", lastBy: "Rivet" })
    expect(publicMessages(readTurn(id, posted.seq))).toEqual([])
    expect(searchGroup(id, "react").hits).toEqual([])
  })

  it("keeps an emoji given before the work when a later message carries the answer", () => {
    const answer = keepReactions("[react 👌]\nI'll fix it.", "Fixed.")
    expect(readReactions(answer)).toMatchObject({ reacts: [{ emoji: "👌" }], text: "Fixed." })
    expect(readReactions(keepReactions("[react 👌]", "(done)"))).toMatchObject({
      reacts: [{ emoji: "👌" }],
      text: "(done)",
    })
    expect(keepReactions("Looking.", "Fixed.")).toBe("Fixed.")
  })

  it("keeps the emoji of a member that otherwise passed, and shows nothing while it types", async () => {
    const { id } = saveGroup("crew", members())
    const started = postGroup(id, readGroup(id).updated, { text: "lunch time" }) as StartedTurn
    await answerGroup(
      started,
      async (m) => ({ id: m.id, name: m.name }) as never,
      async (_group, bot, _input, opts) => {
        if (!opts.judge) return bot.id === "rivet" ? "[react 👀]\nPASS" : "enjoy"
        return '{"speak":true,"why":"expertise","fit":2,"ask":false}'
      },
    )
    const rows = readTurn(id, started.turn.seq).replies
    expect(rows.find((r) => r.member.id === "rivet")).toMatchObject({ state: "done", text: "[react 👀]" })
    expect(preview("[react 👀]\nPAS")).toBe("")
    expect(preview("[react 👀]\nsure")).toBe("[react 👀]\nsure")
  })
})
