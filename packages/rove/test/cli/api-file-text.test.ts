import { chmodSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { readFileText } from "@sma1lboy/rove-client/worktree/file-text.ts"
import type { DiskText } from "@sma1lboy/rove-daemon/text-file.ts"
import { expect, test } from "vitest"
import { FakeClient, stubRuntime } from "./api-handler-fixtures.ts"

const worktree = mkdtempSync(join(tmpdir(), "rove-text-"))
const client = new FakeClient({ "task.get": () => ({ task: { id: "t1", worktreePath: worktree } }) })
const ask = <T>(verb: string, ...args: string[]) =>
  invokeVerb(verb, ["--task-id=t1", ...args], { client, runtime: stubRuntime() }) as Promise<T>
const read = (path: string) => ask<{ path: string; file: DiskText }>("worktree-text", `--path=${path}`)

test("a file is saved byte for byte, with its line endings, missing last newline and permissions", async () => {
  const full = join(worktree, "run.sh")
  writeFileSync(full, "\uFEFFone\r\ntwo")
  chmodSync(full, 0o755)
  const { path, file } = await read("run.sh")
  expect([path, file.text]).toEqual([full, "\uFEFFone\r\ntwo"])
  expect(await ask("worktree-text", "--path=run.sh", `--known=${file.rev}`)).toEqual({ path: full, file: "unchanged" })

  await ask("worktree-write", "--path=run.sh", "--text=\uFEFFone\r\n--two\r\nthree", `--base=${file.rev}`)
  expect(readFileSync(full).toString("hex")).toBe(Buffer.from("\uFEFFone\r\n--two\r\nthree").toString("hex"))
  expect(statSync(full).mode & 0o777).toBe(0o755)

  const stale = await ask<object>("worktree-write", "--path=run.sh", "--text=mine", `--base=${file.rev}`)
  expect(stale).toMatchObject({ conflict: { text: "\uFEFFone\r\n--two\r\nthree" } })
  expect(readFileSync(full, "utf8")).toContain("three")
})

test("a file can be emptied, one outside the worktree is reached by its path, and a missing one is null", async () => {
  const outside = join(mkdtempSync(join(tmpdir(), "rove-text-out-")), "notes.txt")
  writeFileSync(outside, "notes\n")
  const { file } = await read(outside)
  await ask("worktree-write", `--path=${outside}`, "--text=", `--base=${file.rev}`)
  expect(readFileSync(outside, "utf8")).toBe("")
  expect((await read("nope.txt")).file).toBeNull()
})

test("a limited read opens the file that was checked, not where its link points by then", async () => {
  const checked = join(worktree, "checked.txt")
  const secret = join(mkdtempSync(join(tmpdir(), "rove-text-secret-")), "secret.txt")
  writeFileSync(checked, "mine")
  writeFileSync(secret, "secret")
  symlinkSync(secret, join(worktree, "swapped.txt"))
  expect((await readFileText(worktree, "swapped.txt", {}, checked)).file).toMatchObject({ text: "mine" })
  expect((await readFileText(worktree, "swapped.txt", {}, null)).file).toBeNull()
})
