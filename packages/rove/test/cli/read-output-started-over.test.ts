import {
  type SessionTimes,
  hadEarlierConversation,
  readsStartedOver,
} from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { describe, expect, it } from "vitest"

const history = (ids: readonly string[]): EngineHistoryReader =>
  ({ listSessionIdsForWorktree: async () => ids }) as unknown as EngineHistoryReader
const tabs: TerminalTab[] = [
  { id: "tab-1", kind: "engine", title: null, ordinal: 1, vendor: "claude", sessionId: "s-new" },
  { id: "tab-2", kind: "command", title: null, ordinal: 2, command: ["zsh"] },
]
const bot = { worktreePath: "/bots/nova" }
const shown = { history: { sessionId: "s-new", messages: [] } } as never
const at: Record<string, SessionTimes> = {
  "s-old": { born: 100, last: 200 },
  "s-new": { born: 300, last: 400 },
  "s-side": { born: 310, last: 320 },
  "s-side2": { born: 330, last: 340 },
}
const times = async (id: string) => at[id] ?? null
const over = (tabId: string | undefined, ids: readonly string[]) =>
  hadEarlierConversation(bot, tabId, tabs, history(ids), shown, times)

describe("a bot's chat says it started over after /clear", () => {
  it("when the web reads the bot's own engine tab, as it always does", async () => {
    expect(await over("tab-1", ["s-old", "s-new"])).toBe(true)
    expect(await over(undefined, ["s-old", "s-new"])).toBe(true)
    expect(await over("tab-1", ["s-old", "s-side", "s-new"])).toBe(true)
  })

  it("not for a new bot, another tab, or a side session the engine wrote during this conversation", async () => {
    expect(await over("tab-1", ["s-new"])).toBe(false)
    expect(await over("tab-1", [])).toBe(false)
    expect(await over("tab-2", ["s-old", "s-new"])).toBe(false)
    expect(await over("tab-1", ["s-side", "s-new"])).toBe(false)
  })

  it("looks up two sessions however many the bot's home holds", async () => {
    const side = Array.from({ length: 2000 }, (_, i) => `s-${i}`)
    const looked: string[] = []
    const count = async (id: string) => {
      looked.push(id)
      return id === "s-new" ? (at["s-new"] ?? null) : { born: 310, last: 320 }
    }
    expect(await hadEarlierConversation(bot, "tab-1", tabs, history([...side, "s-new"]), shown, count)).toBe(false)
    expect(looked.sort()).toEqual(["s-0", "s-new"])
  })

  it("only a bot's first page checks; cursor polls and the history tail never list sessions", () => {
    const bot = { connector: "bot" } as const
    expect(readsStartedOver(bot, undefined, undefined)).toBe(true)
    expect(readsStartedOver(bot, "c1", "history")).toBe(false)
    expect(readsStartedOver(bot, undefined, "history")).toBe(false)
    expect(readsStartedOver({ connector: undefined }, undefined, undefined)).toBe(false)
  })
})
