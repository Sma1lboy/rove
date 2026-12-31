import {
  type HostTurnState,
  createHeadlessHostBridge,
  createHostIO,
  createLiveState,
} from "@sma1lboy/rove-core/engine/headless/host-runtime.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let printed = ""

beforeEach(() => {
  printed = ""
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    printed += String(text)
    return true
  })
})
afterEach(() => void vi.restoreAllMocks())

function session(bot: boolean) {
  const live = createLiveState("claude", [], null)
  const ended: string[] = []
  const quiet: boolean[] = []
  const turn = { sessionId: "", stops: 0, answer: null, accept: () => {} } as unknown as HostTurnState
  const reporter = { report: async () => {}, raiseGate: async () => true, ownerWatching: () => false } as never
  const { host } = createHeadlessHostBridge({
    engine: "claude",
    cwd: "/",
    reacts: bot,
    io: createHostIO("Claude"),
    live,
    reporter,
    turn,
    report: (kind, detail) => {
      ended.push(kind)
      quiet.push(detail?.quiet === true)
    },
  })
  const seen: string[] = []
  return {
    host,
    live: live.get,
    ended,
    quiet,
    seen,
    write: (...chunks: string[]) => {
      for (const chunk of chunks) {
        host.stream(chunk)
        seen.push(live.get().text)
      }
    },
  }
}

describe("a bot's [react] line while the reply is being written", () => {
  it("never shows, however the engine cuts it into pieces, and the emoji is known before the words", () => {
    const bot = session(true)
    bot.write("[", "re", "act 🎉", "]", "\n\n", "Congr", "ats!")
    expect(bot.seen).toEqual(["", "", "", "", "", "Congr", "Congrats!"])
    expect(bot.live().reacts).toEqual([{ emoji: "🎉", at: expect.any(Number) }])
    bot.host.settle("[react 🎉]\n\nCongrats!")
    expect(bot.live().settled).toBe("Congrats!")
    expect(printed).toContain("Congrats!")
    expect(printed).not.toContain("react")
  })

  it("a reply that is only the line ends the turn as a finished one, with nothing to read", () => {
    const bot = session(true)
    bot.write("[react 👌]")
    bot.host.settle("[react 👌]")
    expect(bot.live().reacts).toEqual([{ emoji: "👌", at: expect.any(Number) }])
    bot.host.turnEnd()
    expect([bot.live().text, bot.live().settled, bot.live().error]).toEqual(["", "", null])
    expect(bot.ended.at(-1)).toBe("turn-complete")
    expect(bot.quiet.at(-1)).toBe(true)
    expect(printed).not.toContain("react")
    bot.write("[react 🎉]", "\nCongrats")
    bot.host.settle("[react 🎉]\nCongrats")
    bot.host.turnEnd()
    expect(bot.quiet.at(-1)).toBe(false)
  })

  it("an emoji outside the set or a line never closed leaves the words and no bracket", () => {
    const odd = session(true)
    odd.write("[react 🦄]\n", "Hi.")
    expect(odd.live().text).toBe("Hi.")
    expect(odd.live().reacts).toBeUndefined()
    const open = session(true)
    open.write("[react 👌", "\nOK, conclusion first.")
    expect(open.live().text.trim()).toBe("OK, conclusion first.")
  })

  it("text that only looks like the line is written out in full", () => {
    const bot = session(true)
    bot.write("[react", " docs](https://react.dev)", " cover this.")
    expect(bot.live().text).toBe("[react docs](https://react.dev) cover this.")
    const short = session(true)
    short.write("[re")
    short.host.settle("[re")
    expect(short.live().settled).toBe("[re")
    expect(printed).toContain("[re")
  })

  it("is left as written in a session that is not a bot", () => {
    const plain = session(false)
    plain.write("[react 👌]", "\nThat is the line.")
    expect(plain.live().text).toBe("[react 👌]\nThat is the line.")
    plain.host.settle("[react 👌]\nThat is the line.")
    expect(plain.live().settled).toBe("[react 👌]\nThat is the line.")
    expect(plain.live().reacts).toBeUndefined()
  })
})
