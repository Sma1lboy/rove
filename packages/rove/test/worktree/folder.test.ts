import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { worktreeDiffFile } from "@sma1lboy/rove-client/worktree/review-read.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { existingFolder, folderPath, listFolder } from "@sma1lboy/rove-core/worktree/folder.ts"
import { expect, test } from "vitest"

const root = mkdtempSync(join(tmpdir(), "rove-folder-"))
const wt = join(root, "wt")
mkdirSync(join(wt, "src"), { recursive: true })
mkdirSync(join(root, "notes"))
writeFileSync(join(root, "notes", "a.md"), "hello\n")
symlinkSync(join(root, "notes"), join(wt, "linked"))

test("a typed folder is read from the session's own folder, from the root, or from home", async () => {
  expect(await folderPath(new LocalExecHost(), wt, "src/")).toBe(join(wt, "src"))
  expect(await folderPath(new LocalExecHost(), wt, "../notes")).toBe(join(root, "notes"))
  expect(await folderPath(new LocalExecHost(), wt, "/")).toBe("/")
  expect(await folderPath(new LocalExecHost(), wt, "~/")).toBe(homeDir())
})

test("a folder anywhere on the computer lists its files, with folders marked, also through a link", async () => {
  expect(await listFolder(wt, "")).toEqual({ dir: wt, files: ["linked/", "src/"] })
  expect(await listFolder(wt, "../notes/")).toEqual({ dir: join(root, "notes"), files: ["a.md"] })
  await expect(listFolder(wt, "/no/such/folder")).rejects.toMatchObject({ code: "NOT_FOUND" })
  await expect(existingFolder(wt, "../notes/a.md")).rejects.toMatchObject({ code: "NOT_FOUND" })
})

test("a file outside the worktree is read by its absolute path", async () => {
  const path = join(root, "notes", "a.md")
  expect(await worktreeDiffFile(wt, path, "working")).toEqual({ kind: "code", text: "hello\n" })
  await expect(worktreeDiffFile(wt, "../notes/a.md", "working")).rejects.toMatchObject({ code: "BAD_ARGS" })
  await expect(worktreeDiffFile(wt, path, "branch")).rejects.toMatchObject({ code: "BAD_ARGS" })
})
