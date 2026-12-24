import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TaskIndexStore } from "@sma1lboy/rove-core/orchestrator/index/store.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const disk = vi.hoisted(() => ({ atRename: undefined as (() => void) | undefined }))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>()
  const rename = async (from: string, to: string) => {
    if (to.endsWith("tasks.json")) disk.atRename?.()
    return actual.rename(from, to)
  }
  return { ...actual, rename, default: { ...actual, rename } }
})

let home: string
let store: TaskIndexStore
const savedTitle = (): string => JSON.parse(readFileSync(store.filePath, "utf8")).tasks[0].title
const session = (title: string) =>
  ({ title, repo: "/r", branch: "", worktreePath: "", status: "backlog", kind: "task", pinned: false }) as never

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-change-while-saving-"))
  disk.atRename = undefined
  store = new TaskIndexStore({ homeDir: home })
  await store.load()
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it("a second change of a session while its first is being written reaches the file", async () => {
  const { id } = await store.create(session("0"))
  let second: Promise<unknown> | undefined
  disk.atRename = () => {
    disk.atRename = undefined
    second = store.update(id, { title: "second" })
  }
  await store.update(id, { title: "first" })
  await second
  expect(savedTitle()).toBe("second")
})
