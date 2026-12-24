import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const disk = vi.hoisted(() => ({ full: false, writes: 0, reads: 0, atRename: undefined as (() => void) | undefined }))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>()
  const rename = async (from: string, to: string) => {
    if (to.endsWith("tasks.json")) {
      disk.atRename?.()
      if (disk.full) throw new Error("ENOSPC: no space left")
      disk.writes++
    }
    return actual.rename(from, to)
  }
  const readFile = ((at: string, how: "utf8") => {
    if (String(at).endsWith("tasks.json")) disk.reads++
    return actual.readFile(at, how)
  }) as typeof actual.readFile
  return { ...actual, rename, readFile, default: { ...actual, rename, readFile } }
})

let home: string
let store: TaskIndexStore
const titles = (): Record<string, string> =>
  Object.fromEntries(
    (JSON.parse(readFileSync(store.filePath, "utf8")).tasks as { id: string; title: string }[]).map((t) => [
      t.id,
      t.title,
    ]),
  )
const session = (title: string) =>
  ({ title, repo: "/r", branch: "", worktreePath: "", status: "backlog", kind: "task", pinned: false }) as never

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-merged-writes-"))
  Object.assign(disk, { full: false, writes: 0, reads: 0, atRename: undefined })
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it("20 changes at once are written together, and the file is not read again when nobody else wrote it", async () => {
  const made = await Promise.all(Array.from({ length: 20 }, (_, i) => store.create(session(`s${i}`))))
  Object.assign(disk, { writes: 0, reads: 0 })
  let told = 0
  store.subscribe(() => told++)
  await Promise.all(made.map(({ id }, i) => store.update(id, { title: `changed ${i}` })))
  expect(disk.writes).toBeLessThanOrEqual(2)
  expect(disk.reads).toBe(0)
  expect(told).toBeLessThanOrEqual(1 + disk.writes)
  expect(Object.values(titles())).toEqual(made.map((_, i) => `changed ${i}`))
})

it("writes the file exactly as before, and leaves the old one whole when it ends in the middle of a write", async () => {
  const { id } = await store.create({
    ...(session("0") as object),
    prompt: 'a "quote"\n\u2028',
    prUrl: undefined,
  } as never)
  await store.remove((await store.create(session("gone"))).id)
  const text = readFileSync(store.filePath, "utf8")
  expect(text).toBe(`${JSON.stringify(JSON.parse(text))}\n`)
  expect(Object.keys(JSON.parse(text))).toEqual(["version", "tasks", "removed"])

  let left = ""
  disk.atRename = () => {
    left = readFileSync(store.filePath, "utf8")
  }
  await store.update(id, { title: "1" })
  expect(left).toBe(text)
  const reopened = new TaskIndexStore({ homeDir: home })
  await reopened.load()
  expect(reopened.list()).toEqual(store.list())
})

it("a change is on disk by the time it is reported as made", async () => {
  const { id } = await store.create(session("0"))
  const seen: string[] = []
  await Promise.all(
    ["1", "2", "3"].map((title) => store.update(id, { title }).then(() => seen.push(titles()[id] as string))),
  )
  expect(seen).toEqual(["3", "3", "3"])
})

it.each(["in a new file", "in place, with the same size and time"])(
  "keeps what another process wrote right after our own write, %s",
  async (how) => {
    const [mine, theirs] = [await store.create(session("mine")), await store.create(session("0000"))]
    const text = readFileSync(store.filePath, "utf8").replace('"0000"', '"1111"')
    const { atime, mtime } = statSync(store.filePath)
    if (how === "in a new file") {
      writeFileSync(`${store.filePath}.other`, text)
      renameSync(`${store.filePath}.other`, store.filePath)
    } else {
      writeFileSync(store.filePath, text)
      utimesSync(store.filePath, atime, mtime)
    }
    await store.update(mine.id, { title: "mine too" })
    expect(titles()).toEqual({ [mine.id]: "mine too", [theirs.id]: "1111" })
  },
)

it("changes that could not be written are all taken back, also two of the same session", async () => {
  const { id } = await store.create(session("0"))
  disk.full = true
  const both = await Promise.allSettled([store.update(id, { title: "1" }), store.update(id, { title: "2" })])
  expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"])
  expect(store.get(id)?.title).toBe("0")
})

it("every change of a failed write fails, and a later change is tried again and kept", async () => {
  const made = await Promise.all(["a", "b", "c"].map((title) => store.create(session(title))))
  const [a, b, c] = made.map((t) => String(t.id)) as [string, string, string]
  disk.full = true
  const first = Promise.allSettled([store.update(a, { title: "a1" }), store.remove(b), store.create(session("new"))])
  expect((await first).map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"])
  const later = await Promise.allSettled([store.update(c, { title: "c1" }), store.move(a, 1)])
  expect(later.map((r) => r.status)).toEqual(["rejected", "rejected"])
  expect(store.list()).toEqual(made)

  disk.full = false
  await store.update(c, { title: "c2" })
  expect(titles()).toEqual({ [a]: "a", [b]: "b", [c]: "c2" })
})

it("a change made on top of one that failed goes back to the last saved value when it fails too", async () => {
  const { id } = await store.create(session("0"))
  let second: Promise<unknown> = Promise.resolve()
  disk.full = true
  disk.atRename = () => {
    disk.atRename = undefined
    second = store.update(id, { title: "2" })
  }
  const first = store.update(id, { title: "1" })
  await expect(first).rejects.toThrow("ENOSPC")
  await expect(second).rejects.toThrow("ENOSPC")
  expect(store.list().map((t) => t.title)).toEqual(["0"])
})

it("a session deleted while it is being written does not come back for a moment", async () => {
  const [kept, gone] = [await store.create(session("kept")), await store.create(session("gone"))]
  const shown: string[][] = []
  let removal: Promise<unknown> = Promise.resolve()
  disk.atRename = () => {
    disk.atRename = undefined
    removal = store.remove(gone.id)
    store.subscribe((tasks) => shown.push(tasks.map((t) => t.title)))
  }
  await store.update(gone.id, { title: "gone too" })
  await removal
  expect(shown.length).toBeGreaterThan(1)
  expect(shown.every((titles) => titles.join() === "kept")).toBe(true)
  expect(titles()).toEqual({ [kept.id]: "kept" })
})

it("a change that cannot be turned into text fails, and the ones beside it can still be saved", async () => {
  const [a, b] = [await store.create(session("a")), await store.create(session("b"))]
  const both = await Promise.allSettled([
    store.update(a.id, { title: "a1" }),
    store.update(b.id, { title: 1n as unknown as string }),
    store.remove(a.id),
  ])
  expect(both.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"])
  expect(store.list()).toEqual([a, b])
  await store.update(a.id, { title: "a2" })
  expect(titles()).toEqual({ [a.id]: "a2", [b.id]: "b" })
})

it("whenever the process ends, every change reported as made is in the file", async () => {
  const made = await Promise.all(Array.from({ length: 8 }, (_, i) => store.create(session(`${i}`))))
  const reported = new Map<string, number>()
  let looked = 0
  const check = () => {
    looked++
    const saved = titles()
    for (const [id, n] of reported) expect(Number(saved[id])).toBeGreaterThanOrEqual(n)
  }
  disk.writes = 0
  disk.atRename = check
  await Promise.all(
    made.map(async ({ id }, i) => {
      for (let n = 100; n < 106; n++) {
        await new Promise((resolve) => setTimeout(resolve, (i * n) % 4))
        await store.update(id, { title: `${n}` })
        reported.set(id, n)
        check()
      }
    }),
  )
  expect(looked).toBeGreaterThan(48)
  expect(disk.writes).toBeLessThan(48)
})
