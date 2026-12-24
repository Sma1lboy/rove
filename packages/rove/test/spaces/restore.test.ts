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

it("brings the page back when its whole folder is gone", async () => {
  rmSync(join(home, "mod", "web"), { recursive: true })
  await spaces.restore(space, owner, 1, false)
  expect(readFileSync(index, "utf8")).toBe("one")
})
