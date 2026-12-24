import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test"
import {
  type Elsewhere,
  type HitState,
  type Reply,
  type SaidQuery,
  hitSearch,
  searchSaid,
} from "../src/lib/search-hits.ts"

const reply = (title: string): Reply => ({
  matches: [{ taskId: title, title, role: "user", at: "2026-11-05T00:00:00Z", snippet: title }],
  skipped: [],
  truncated: false,
})

describe("rail conversation search", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  test("a slow reply for an older query never replaces the newer one", async () => {
    const pending = new Map<string, { promise: Promise<Reply>; resolve: (r: Reply) => void }>()
    const seen: HitState[] = []
    const search = hitSearch(
      (q) => {
        const slot = Promise.withResolvers<Reply>()
        pending.set(q, slot)
        return slot.promise
      },
      (state) => seen.push(state),
      300,
    )
    search.run("old")
    vi.advanceTimersByTime(300)
    search.run("new")
    vi.advanceTimersByTime(300)
    const fresh = pending.get("new")
    const stale = pending.get("old")
    fresh?.resolve(reply("new"))
    await fresh?.promise
    stale?.resolve(reply("old"))
    await stale?.promise
    const done = seen.filter((s) => s.kind === "done")
    expect(done).toHaveLength(1)
    expect(done[0]?.kind === "done" && done[0].query).toBe("new")
  })

  test("this computer's matches show at once, and another machine's join them by the same order when they come", async () => {
    const seen: HitState[] = []
    const far = Promise.withResolvers<Elsewhere>()
    const said = (title: string, at: string, snippet: string) => ({
      taskId: title,
      title,
      role: "user" as const,
      at,
      snippet,
    })
    const search = hitSearch(
      async () => ({ ...reply("x"), matches: [said("here", "2026-11-05T00:00:00Z", "token for the relay")] }),
      (state) => seen.push(state),
      300,
      () => far.promise,
    )
    search.run("relay token")
    vi.advanceTimersByTime(300)
    await Promise.resolve()
    await Promise.resolve()
    const first = seen.at(-1)
    expect(first).toMatchObject({ kind: "done", waiting: true, reply: { matches: [{ title: "here" }] } })
    far.resolve({
      matches: [said("deck", "2026-10-01T00:00:00Z", "the relay token expired")],
      skipped: [],
      truncated: false,
      notSearched: [{ machine: "mini", reason: "no-answer" }],
    })
    await far.promise
    await new Promise<void>((resolve) => process.nextTick(resolve))
    const last = seen.at(-1)
    expect(last).not.toHaveProperty("waiting")
    expect(last).toMatchObject({
      reply: {
        matches: [{ title: "deck" }, { title: "here" }],
        notSearched: [{ machine: "mini", reason: "no-answer" }],
      },
    })
  })

  test("typing on inside the debounce asks once, and under two characters asks nothing", () => {
    const asked: string[] = []
    const search = hitSearch(
      async (q) => {
        asked.push(q)
        return reply(q)
      },
      () => {},
      300,
    )
    search.run("ab")
    vi.advanceTimersByTime(100)
    search.run("abc")
    vi.advanceTimersByTime(300)
    search.run("a")
    vi.advanceTimersByTime(300)
    expect(asked).toEqual(["abc"])
  })
})

describe("what was said in one workspace", () => {
  const said = [
    ...Array.from({ length: 25 }, (_, i) => ({ repo: "/r/busy", ...reply(`busy-${i}`).matches[0] })),
    { repo: "/r/app", ...reply("ours").matches[0] },
  ] as (Reply["matches"][number] & { repo: string })[]
  const bridge = async ({ repo, limit = 20 }: SaidQuery): Promise<Reply> => {
    if (repo === "/r/moved") throw Object.assign(new Error("moved"), { code: "REPO_UNRESOLVABLE" })
    const mine = said.filter((hit) => !repo || hit.repo === repo)
    return { matches: mine.slice(0, limit), skipped: [], truncated: mine.length > limit }
  }

  test("is found behind 25 newer matches from another workspace", async () => {
    const { matches } = await searchSaid(bridge, "refund", "/r/app")
    expect(matches.map((hit) => hit.taskId)).toEqual(["ours"])
  })

  test("a workspace whose folder moved is still searched, past the first 20 matches", async () => {
    const { matches } = await searchSaid(bridge, "refund", "/r/moved")
    expect(matches.map((hit) => hit.taskId)).toContain("ours")
  })
})
