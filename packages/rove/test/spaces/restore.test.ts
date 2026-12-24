import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import { Spaces } from "@sma1lboy/rove-daemon/daemon/spaces/spaces.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

const space = "local.board/board"
const owner = { role: "owner", by: { kind: "owner", id: "mac", name: "Mac" } } as const
let home: string
let index: string
let spaces: Spaces
let whileSaving: () => void

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-restore-"))
  mkdirSync(join(home, "mod", "web"), { recursive: true })
  index = join(home, "mod", "web", "index.html")
  whileSaving = () => {}
  spaces = new Spaces({
    homeDir: home,
    bus: new DaemonEventBus(),
    tasks: () => [],
    now: () => {
      whileSaving()
      return Date.now()
    },
  })
  const said = { id: "board", title: "Board", dir: "web", sessions: "own", jobs: [] } as const
  spaces.sync([{ root: join(home, "mod"), manifest: { id: "local.board", spaces: [said] } }])
  writeFileSync(index, "one")
  await spaces.check(space)
  writeFileSync(index, "two, never saved")
})
afterEach(async () => {
  await spaces.close()
  rmSync(home, { recursive: true, force: true })
})

const textOf = async (version: number): Promise<string> => {
  const { base64 } = await spaces.file(space, owner, version, "index.html")
  return Buffer.from(base64, "base64").toString()
}

it("saves what is written while it goes back before putting the old page over it", async () => {
  whileSaving = () => {
    whileSaving = () => {}
    writeFileSync(index, "three, written meanwhile")
  }
  expect((await spaces.restore(space, owner, 1, false)).version).toBe(4)
  expect(readFileSync(index, "utf8")).toBe("one")
  expect([await textOf(2), await textOf(3), await textOf(4)]).toEqual([
    "two, never saved",
    "three, written meanwhile",
    "one",
  ])
})

it("gives up without touching the page or the data when the writing does not stop", async () => {
  await spaces.write(space, owner, [{ key: "n", value: 1 }])
  let n = 0
  whileSaving = () => writeFileSync(index, `edit ${++n}`)
  await expect(spaces.restore(space, owner, 1, true)).rejects.toThrow("still being changed")
  whileSaving = () => {}
  expect(readFileSync(index, "utf8")).toBe(`edit ${n}`)
  expect((await spaces.open(space, owner)).data).toMatchObject({ snapshot: { rows: [{ key: "n", value: 1 }] } })
})

it("keeps the page and data it goes back from as a version, so going back can itself be undone", async () => {
  const n = async () => (await spaces.open(space, owner)).data
  const holds = (value: number) => ({ snapshot: { rows: [{ key: "n", value }] } })
  await spaces.write(space, owner, [{ key: "n", value: 1 }])
  await spaces.check(space)
  await spaces.write(space, owner, [{ key: "n", value: 2 }])

  const back = await spaces.restore(space, owner, 2, true)
  expect(await n()).toMatchObject(holds(1))
  expect((await spaces.versions(space)).map(({ version }) => version)).toEqual([3, 2, 1])

  await spaces.restore(space, owner, 3, true)
  expect(await n()).toMatchObject(holds(2))

  const first = await spaces.restore(space, owner, 1, true)
  expect(await n()).toMatchObject({ snapshot: { rows: [] } })
  await spaces.write(space, owner, [{ key: "n", value: 9 }])
  await spaces.restore(space, owner, first.version, true)
  expect([readFileSync(index, "utf8"), await n()]).toMatchObject(["one", { snapshot: { rows: [] } }])
  expect(back.version).toBe(3)
})

it("brings the page back when its whole folder is gone", async () => {
  rmSync(join(home, "mod", "web"), { recursive: true })
  await spaces.restore(space, owner, 1, false)
  expect(readFileSync(index, "utf8")).toBe("one")
})

it("still takes a bridge's links when one space's data cannot be opened", async () => {
  const said = (id: string) => ({ id, title: id, dir: "web", sessions: "own", jobs: [] }) as const
  const broken = join(home, ".rove", "mods", "local.board", "spaces", "broken")
  mkdirSync(broken, { recursive: true })
  writeFileSync(join(broken, "data.db"), "not a database".repeat(100))
  const manifest = { id: "local.board", spaces: [said("broken"), said("board")] }
  spaces.sync([{ root: join(home, "mod"), manifest }])
  const links = ["broken", "board"].map((id) => ({ id, space: `local.board/${id}`, role: "operate" as const }))
  await spaces.links({ bridge: "b1", web: "http://127.0.0.1:7890", sharing: true, links }, { client: 1, ask: () => {} })
  const { spaces: listed, web } = await spaces.list()
  expect(web).toBe("http://127.0.0.1:7890")
  expect(listed).toMatchObject([
    { shared: true, error: "its data cannot be opened" },
    { space, shared: true },
  ])
  expect(listed[1]).not.toHaveProperty("error")
})
