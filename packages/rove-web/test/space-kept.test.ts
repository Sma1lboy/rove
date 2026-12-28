import { afterEach, beforeEach, expect, test } from "bun:test"
import { MemorySpace, type SpaceActor, SpaceError, type SpaceSnapshot } from "@sma1lboy/rove-mod-sdk/contract"
import { BridgeRequestError } from "../src/bridge.ts"
import { KeptWrites, claimSpaceWrites, keptWrites } from "../src/spaces/kept-writes.ts"
import { SPACE_WRITES, holdPage } from "../src/unsent/pages.ts"

const SPACE = "local.pad/board"
const by = (id: string): SpaceActor => ({ role: "owner", by: { kind: "owner", id, name: id } })
const before = { localStorage: Reflect.get(globalThis, "localStorage"), navigator: globalThis.navigator }
let disk: Map<string, string>

beforeEach(() => {
  disk = new Map()
  const storage = {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => void disk.set(key, value),
    removeItem: (key: string) => void disk.delete(key),
    key: (at: number) => [...disk.keys()][at] ?? null,
    get length() {
      return disk.size
    },
  }
  const locks = {
    request: async (_: string, options: unknown, run?: (lock: unknown) => unknown) =>
      typeof options === "function" ? undefined : run?.({}),
  }
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
  Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true })
  holdPage()
})
afterEach(() => {
  Object.defineProperty(globalThis, "localStorage", { value: before.localStorage, configurable: true })
  Object.defineProperty(globalThis, "navigator", { value: before.navigator, configurable: true })
})

function setup(space = new MemorySpace()) {
  const line = { down: false, lostAnswer: false, full: false }
  const sent: number[] = []
  const hooks: (() => void)[] = []
  const client = {
    onOpen: (hook: () => void) => {
      hooks.push(hook)
      if (!line.down) hook()
      return () => {}
    },
    request: async (_: string, { writes }: { writes: { key: string; remove?: true }[] }) => {
      if (line.down) throw new BridgeRequestError("NOT_CONNECTED", "not connected")
      sent.push(writes.length)
      if (line.full && writes.some((write) => !write.remove))
        throw new BridgeRequestError("SPACE_FULL", "this space is full")
      try {
        const written = space.write(writes, by("me"))
        if (line.lostAnswer) throw new BridgeRequestError("NOT_CONNECTED", "lost midway")
        return written
      } catch (err) {
        if (err instanceof SpaceError) throw new BridgeRequestError(err.code, err.message, err.data)
        throw err
      }
    },
  } as never
  const open = () => {
    line.down = false
    line.lostAnswer = false
    for (const hook of hooks) hook()
  }
  return { space, line, client, sent, open }
}

const values = (space: MemorySpace) =>
  Object.fromEntries((space.open() as { snapshot: SpaceSnapshot }).snapshot.rows.map((r) => [r.key, r.value]))
const left = () => [...disk.keys()].filter((key) => key.startsWith(SPACE_WRITES))
const fromClosedPage = () => {
  for (const [key, value] of [...disk]) {
    if (!key.startsWith(SPACE_WRITES)) continue
    disk.delete(key)
    disk.set(key.replace("rove.unsent.", "rove.unsent.closed-"), value)
  }
}
const settled = () => Bun.sleep(5)

test("a kept write is on disk before it is sent, waits out a lost line, and answers once it is saved", async () => {
  const { space, line, client, open } = setup()
  const kept = new KeptWrites(client, SPACE)
  line.down = true
  let answered = false
  const asked = kept
    .add([{ key: "el/1", value: "a" }], () => 0)
    .then(() => {
      answered = true
    })
  expect(left()).toHaveLength(1)
  await settled()
  expect([answered, kept.unsaved.get()]).toEqual([false, { count: 1, error: null }])
  expect(kept.over(new Map()).map(({ key, value }) => [key, value])).toEqual([["el/1", "a"]])
  open()
  await asked
  expect([values(space), left(), kept.unsaved.get().count]).toEqual([{ "el/1": "a" }, [], 0])
})

test("what waited goes out together, and the newest value of a key wins", async () => {
  const { space, line, client, sent, open } = setup()
  const kept = new KeptWrites(client, SPACE)
  line.down = true
  const asked = [1, 2, 3, 1].map((n, i) => kept.add([{ key: `el/${n}`, value: i }], () => 0))
  open()
  await Promise.all(asked)
  expect(values(space)).toEqual({ "el/1": 3, "el/2": 1, "el/3": 2 })
  expect(sent).toEqual([3])
})

test("a full space says so, keeps what it refused, and takes it once there is room", async () => {
  const { space, line, client } = setup()
  const kept = new KeptWrites(client, SPACE)
  await kept.add([{ key: "el/old", value: 1 }], () => 0)
  line.full = true
  const refused = await kept.add([{ key: "el/new", value: 2 }], () => 0).catch((err) => err.code)
  expect([refused, kept.unsaved.get(), left().length]).toEqual(["SPACE_FULL", { count: 1, error: "SPACE_FULL" }, 1])
  line.full = false
  await kept.add([{ key: "el/old", remove: true }], () => 1)
  await settled()
  expect([values(space), kept.unsaved.get()]).toEqual([{ "el/new": 2 }, { count: 0, error: null }])
})

test("a page closed too early leaves its writes to the next one", async () => {
  const { line, client } = setup()
  line.down = true
  const kept = new KeptWrites(client, SPACE)
  void kept.add([{ key: "el/1", value: "a" }], () => 0)
  void kept.add(
    [
      { key: "el/1", value: "b" },
      { key: "el/2", value: "c" },
    ],
    () => 0,
  )
  await settled()
  fromClosedPage()
  const next = setup()
  await claimSpaceWrites(next.client)
  await settled()
  expect([values(next.space), left()]).toEqual([{ "el/1": "b", "el/2": "c" }, []])
})

test("an answer that never came does not lose the write after it", async () => {
  const space = new MemorySpace(() => Date.now() + 1000)
  const { line, client } = setup(space)
  line.lostAnswer = true
  const kept = new KeptWrites(client, SPACE)
  void kept.add([{ key: "el/1", value: "a" }], () => 0)
  await settled()
  line.down = true
  void kept.add([{ key: "el/1", value: "b" }], () => 0)
  fromClosedPage()
  const next = setup(space)
  await claimSpaceWrites(next.client)
  await settled()
  expect(values(space)).toEqual({ "el/1": "b" })
})

test("what another device changed or erased later is not put back", async () => {
  let now = Date.now()
  const space = new MemorySpace(() => now)
  space.write(
    [
      { key: "el/1", value: "first" },
      { key: "el/2", value: "first" },
    ],
    by("ipad"),
  )
  const { line, client } = setup(space)
  line.down = true
  const kept = new KeptWrites(client, SPACE)
  void kept.add([{ key: "el/1", value: "mine" }], () => 1)
  void kept.add([{ key: "el/2", value: "mine" }], () => 2)
  now += 60_000
  space.write(
    [
      { key: "el/1", value: "theirs" },
      { key: "el/2", remove: true },
    ],
    by("ipad"),
  )
  fromClosedPage()
  const next = setup(space)
  await claimSpaceWrites(next.client)
  await settled()
  expect([values(space), left(), keptWrites(next.client, SPACE).unsaved.get().count]).toEqual([
    { "el/1": "theirs" },
    [],
    0,
  ])
})

test("keep does not take ifRev, and a value that can never be saved is refused at once", async () => {
  const kept = new KeptWrites(setup().client, SPACE)
  expect(() => kept.add([{ key: "el/1", value: 1, ifRev: 2 }], () => 0)).toThrow("keep and ifRev")
  expect(() => kept.add([{ key: "el/1", value: "x".repeat(40_000) }], () => 0)).toThrow("32 KB")
  expect(left()).toEqual([])
})
