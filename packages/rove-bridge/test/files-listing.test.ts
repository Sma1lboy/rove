import { beforeEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { listFiles, listIgnoredFiles } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { createListing } from "../src/ops/files/listing.ts"
import type { BridgeApi } from "../src/ops/types.ts"

let root = ""
let reads = 0
let clock = 0
let far: string[] | null = null
const api = {
  verb: async (name: string) => {
    if (name === "get-task") return { task: { worktreePath: root } }
    reads++
    return { files: far }
  },
  machineOf: () => (far ? "deck" : undefined),
} as unknown as BridgeApi

const settle = (...folders: string[]) => {
  for (const folder of folders) utimesSync(join(root, folder), 1_000, 1_000)
}
const put = (path: string) => writeFileSync(join(root, path), "x")

function lister() {
  const list = createListing({
    listFiles: (at) => {
      reads++
      return listFiles(at)
    },
    now: () => clock,
  })
  return async () => (await list("t1", api, "current")).files
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-listing-"))
  reads = 0
  clock = 0
  far = null
  Bun.spawnSync(["git", "init", "-q", root])
  mkdirSync(join(root, "src"))
  put("a.ts")
  put("src/b.ts")
  settle(".", "src")
})

test("a folder where no file came or went is not read again, and one where any did is", async () => {
  const list = lister()
  expect(await list()).toEqual(["a.ts", "src/b.ts"])
  writeFileSync(join(root, "src/b.ts"), "longer text")
  await list()
  await list()
  expect(reads).toBe(1)

  put("src/made.ts")
  expect(await list()).toEqual(["a.ts", "src/b.ts", "src/made.ts"])
  rmSync(join(root, "src/made.ts"))
  expect(await list()).toEqual(["a.ts", "src/b.ts"])
  renameSync(join(root, "a.ts"), join(root, "c.ts"))
  expect(await list()).toEqual(["c.ts", "src/b.ts"])
})

test("a file put later into a folder made while the list was shown is listed", async () => {
  const list = lister()
  await list()
  mkdirSync(join(root, "src/new/deep"), { recursive: true })
  await list()
  settle(".", "src", "src/new", "src/new/deep")
  await list()
  const before = reads
  await list()
  expect(reads).toBe(before)
  put("src/new/deep/late.ts")
  expect(await list()).toContain("src/new/deep/late.ts")
})

test("another computer's list is read again once it is a few seconds old, never answered from the old one", async () => {
  far = ["one.ts"]
  const list = lister()
  await list()
  far = ["two.ts"]
  expect(await list()).toEqual(["one.ts"])
  clock = 6_000
  expect(await list()).toEqual(["two.ts"])
  expect(reads).toBe(2)
})

test("the same files in another folder are not called unchanged", async () => {
  const list = createListing({ listFiles, now: () => clock })
  const before = await list("t1", api, "current")
  const other = mkdtempSync(join(tmpdir(), "rove-listing-"))
  Bun.spawnSync(["git", "init", "-q", other])
  mkdirSync(join(other, "src"))
  for (const path of before.files) writeFileSync(join(other, path), "x")
  root = other
  const after = await list("t1", api, "current")
  expect(after.files).toEqual(before.files)
  expect(after.key).not.toBe(before.key)
})

test("the list of ignored files is right at once too, also in a folder that had none", async () => {
  writeFileSync(join(root, ".gitignore"), "*.log\n")
  put("old.log")
  settle(".")
  const list = createListing({ listFiles: listIgnoredFiles, now: () => clock, besideFiles: listFiles })
  const ignored = async () => (await list("t1", api, "current")).files
  expect(await ignored()).toEqual(["old.log"])
  clock += 30_000
  put("src/new.log")
  expect((await ignored()).toSorted()).toEqual(["old.log", "src/new.log"])
  rmSync(join(root, "old.log"))
  expect(await ignored()).toEqual(["src/new.log"])
})

test("on another computer the ignored files are read again, not answered from an old copy", async () => {
  far = ["old.log"]
  const list = createListing({ listFiles: listIgnoredFiles, now: () => clock, flags: ["--ignored"] })
  expect((await list("t1", api, "current")).files).toEqual(["old.log"])
  clock += 30_000
  far = ["new.log"]
  expect((await list("t1", api, "current")).files).toEqual(["new.log"])
})

test("a worktree deleted from disk is named as gone, listed before or not", async () => {
  const list = lister()
  await list()
  rmSync(root, { recursive: true })
  await expect(list()).rejects.toMatchObject({ code: "WORKTREE_GONE" })
  await expect(lister()()).rejects.toMatchObject({ code: "WORKTREE_GONE" })
  await expect(listFiles(root)).rejects.toThrow(`the folder ${root} does not exist`)
})
