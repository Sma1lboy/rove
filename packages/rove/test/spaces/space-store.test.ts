import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  MemorySpace,
  type SpaceActor,
  type SpaceCatchUp,
  spaceErrorOf,
} from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { SpaceStore } from "@sma1lboy/rove-daemon/daemon/spaces/space-store.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const owner: SpaceActor = { role: "owner", by: { kind: "owner", id: "mac", name: "Mac" } }
const guest: SpaceActor = { role: "operate", by: { kind: "guest", id: "g1", name: "Ann" } }
const code = (run: () => unknown): string | undefined => {
  try {
    run()
  } catch (err) {
    return spaceErrorOf(err)?.code ?? String(err)
  }
  return undefined
}
const table = (data: SpaceCatchUp): Record<string, unknown> =>
  Object.fromEntries("snapshot" in data ? data.snapshot.rows.map((row) => [row.key, row.value]) : [])

let dir: string
let clock: number
let store: SpaceStore
const open = (limits?: { historyBytes: number; historyMs: number }) => SpaceStore.open(dir, () => clock, limits)
const set = (key: string, value: unknown, actor = owner) => store.write([{ key, value }], actor)

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-space-"))
  clock = 1_000_000
  store = await open()
})
afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

describe("a space's data", () => {
  it("answers like the reference every client is built against, and is there after a restart", async () => {
    const reference = new MemorySpace(() => clock)
    const batches = [
      [{ key: "card/1", value: { t: "a" } }],
      [
        { key: "card/2", value: 2 },
        { key: "card/1", value: { t: "a" } },
      ],
      [{ key: "card/1", value: { t: "b" }, ifRev: 1 }],
      [
        { key: "card/2", remove: true },
        { key: "gone", remove: true },
      ],
    ]
    for (const batch of batches) expect(store.write(batch, owner)).toEqual(reference.write(batch, owner))
    expect(store.open()).toEqual(reference.open())
    expect(code(() => store.write([{ key: "card/1", value: 0, ifRev: 1 }], owner))).toBe("SPACE_CONFLICT")
    expect(code(() => set("ext/npm", 1))).toBe("SPACE_FORBIDDEN")
    store.close()
    store = await open()
    expect(store.open()).toEqual(reference.open())
    expect(store.open(2)).toMatchObject({
      rev: 4,
      changes: [
        { key: "card/1", rev: 3 },
        { key: "card/2", removed: true },
      ],
    })
  })

  it("lands a batch whole or not at all", () => {
    set("a", 1)
    const big = "x".repeat(32 * 1024 - 2)
    const batch = Array.from({ length: 100 }, (_, i) => ({ key: `k${i}`, value: big }))
    store.write(batch, guest)
    expect(
      code(() =>
        store.write(
          batch.map((w) => ({ ...w, key: `m${w.key}` })),
          guest,
        ),
      ),
    ).toBe("SPACE_FULL")
    expect(store.rev).toBe(101)
    expect(Object.keys(table(store.open()))).toHaveLength(101)
  })

  it("drops only history when it is full, and says so by sending everything", async () => {
    store.close()
    store = await open({ historyBytes: 2000, historyMs: 1000 })
    set("still", "here")
    for (let i = 0; i < 50; i++) set("busy", `${i}`.repeat(50))
    expect(store.reachesBackTo).toBeGreaterThan(30)
    expect(store.open(1)).toHaveProperty("snapshot")
    expect(store.open(50)).toHaveProperty("changes")
    expect(table(store.open())).toMatchObject({ still: "here" })
    clock += 2000
    set("later", 1)
    expect(store.reachesBackTo).toBe(51)
    expect(code(() => store.goBackTo(40, owner.by))).toBe("SPACE_NO_VERSION")
  })

  it("goes back as a new change, which can itself be undone", () => {
    set("a", 1)
    set("b", 1)
    const then = store.rev
    set("a", 2)
    store.write([{ key: "b", remove: true }], owner)
    set("c", 3)
    const late = store.rev
    store.goBackTo(then, owner.by)
    expect(table(store.open())).toEqual({ a: 1, b: 1 })
    store.goBackTo(late, owner.by)
    expect(table(store.open())).toEqual({ a: 2, c: 3 })
  })
})

describe("the shared mark", () => {
  it("is set before a guest's first write lands, and nothing but clearing takes it off", async () => {
    set("mine", "before")
    expect(store.shared).toBe(false)
    set("theirs", "<script>", guest)
    set("mine", "after")
    store.write([{ key: "theirs", remove: true }], owner)
    store.goBackTo(1, owner.by)
    store.markShared()
    store.close()
    store = await open({ historyBytes: 1, historyMs: 1 })
    set("more", 1)
    expect(store.shared).toBe(true)
    store.clearShared("before", owner.by)
    expect(store.shared).toBe(false)
    expect(table(store.open())).toEqual({ mine: "before" })
    expect(code(() => store.goBackTo(2, owner.by))).toBe("SPACE_NO_VERSION")
  })

  it("stays when its copy cannot be read, until everything is emptied", () => {
    set("mine", 1)
    set("theirs", 1, guest)
    const path = join(dir, "shared.json")
    writeFileSync(path, readFileSync(path, "utf8").slice(0, -3))
    expect(code(() => store.clearShared("before", owner.by))).toBe("SPACE_NO_COPY")
    expect(store.shared).toBe(true)
    store.clearShared("empty", owner.by)
    expect(store.shared).toBe(false)
    expect(table(store.open())).toEqual({})
  })

  it("frees a link's hourly starts one by one as they turn an hour old, and keeps them past many other runs", () => {
    const hour = 60 * 60 * 1000
    const add = (id: string, source: string, state: "started" | "waiting" = "started") => {
      const ask = { label: "Go", repo: "/app", session: "own", prompt: "go" } as const
      store.runs.add({ id, job: "go", by: guest.by, state, at: clock }, ask, source)
      if (state === "started") store.runs.move(id, "started", "done")
    }
    add("a", "l1")
    clock += 1000
    add("b", "l1")
    add("w", "l1", "waiting")
    for (let n = 0; n < 250; n++) add(`o${n}`, "l2")
    expect(store.runs.msUntilNextStart("l1", 3)).toBe(0)
    expect(store.runs.msUntilNextStart("l1", 2)).toBe(hour - 1000)
    clock += hour - 1000
    expect(store.runs.msUntilNextStart("l1", 2)).toBe(0)
    expect(store.runs.msUntilNextStart("l1", 1)).toBe(1000)
  })
})
