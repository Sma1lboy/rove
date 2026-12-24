import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { readTextFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { textOps } from "../src/ops/files/text.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { createDiffOps } from "../src/rove-ops-diff.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { run } from "./ops-harness.ts"

test("a save carries the whole text, also an empty one, and the version it was based on", async () => {
  const { calls } = await run(textOps, "files.save", { taskId: "t1", path: "a.ts", text: "", base: "r1" })
  expect(calls).toEqual([
    { kind: "verb", name: "worktree-write", payload: ["--task-id=t1", "--path=a.ts", "--base=r1", "--text="] },
  ])
  await expect(run(textOps, "files.save", { taskId: "t1", path: "a.ts" })).rejects.toMatchObject({ code: "BAD_ARGS" })
})

test("a read-only file is saved, also by an older Rove that wants --force first", async () => {
  const asked: (readonly string[])[] = []
  const api = {
    verb: async (_name: string, argv: readonly string[]) => {
      asked.push(argv)
      if (!argv.includes("--force")) throw new BridgeError("FILE_READ_ONLY", "a.ts is read-only")
      return { rev: "r2" }
    },
  } as unknown as BridgeApi
  const args = { taskId: "t1", path: "a.ts", text: "x", base: "r1" }
  expect(await textOps["files.save"]?.run(args, { api })).toEqual({ rev: "r2", locked: true })
  expect(asked).toHaveLength(2)
})

test("an older Rove still opens a file, and is not sent one it would save cut short or in UTF-8", async () => {
  const asked: (readonly string[])[] = []
  const api = {
    verb: async (name: string, argv: readonly string[]) => {
      asked.push(argv)
      const unknown = argv.find((arg) => /^--(from|encoding|more|staged|offset)\b/.test(arg))?.split("=")[0]
      if (unknown) throw new BridgeError("BAD_FLAG", `unknown flag ${unknown} for "${name}"`, { machine: "deck" })
      return { path: "/w/a.ts", file: null }
    },
  } as unknown as BridgeApi
  const ask = (op: string, args: object) => textOps[op]?.run({ taskId: "t1", path: "a.ts", ...args }, { api })
  expect(await ask("files.text", { from: 0 })).toEqual({ path: "/w/a.ts", file: null })
  expect(asked.at(-1)).toEqual(["--task-id=t1", "--path=a.ts"])
  const tooOld = { code: "MACHINE_VERSION_SKEW" }
  await expect(ask("files.text", { from: 0, encoding: "big5" })).rejects.toMatchObject(tooOld)
  await expect(ask("files.save", { text: "x", more: true })).rejects.toMatchObject(tooOld)
  await expect(ask("files.save", { text: "x", encoding: "big5" })).rejects.toMatchObject(tooOld)
})

test("a file is shown as it is on disk now, not as it was a moment ago", async () => {
  const worktreePath = mkdtempSync(join(tmpdir(), "rove-shown-"))
  const ops = createDiffOps({} as BridgeApi, async (id) => ({ id, worktreePath }) as SerializedTask)
  const shown = () => ops.diffFile("t1", "a.txt", "working", false, undefined, true)
  for (const text of ["before", "after"]) {
    writeFileSync(join(worktreePath, "a.txt"), text)
    const { version } = await readFilePart(worktreePath, "a.txt", 0, 1)
    expect(await shown()).toMatchObject({ kind: "code", text, version })
  }
})

test("a shown file names the version the editor knows it by, but only when its text is the file to the letter", async () => {
  const worktreePath = mkdtempSync(join(tmpdir(), "rove-shown-"))
  const ops = createDiffOps({} as BridgeApi, async (id) => ({ id, worktreePath }) as SerializedTask)
  const revs = async (bytes: string | Uint8Array) => {
    writeFileSync(join(worktreePath, "a.txt"), bytes)
    const shown = (await ops.diffFile("t1", "a.txt", "working", false, undefined, true)) as {
      text: string
      rev?: string
    }
    const disk = readTextFile(worktreePath, "a.txt")
    return { same: shown.rev === disk?.rev, letters: shown.text === disk?.text }
  }
  for (const text of ["", "one\r\ntwo", "城市😀\n"]) expect(await revs(text)).toEqual({ same: true, letters: true })
  const marked = await revs("\uFEFFmarked")
  expect(marked.same).toBe(marked.letters)
  expect((await revs(new Uint8Array([0xb3, 0xc7, 0x0a]))).same).toBe(false)
  expect((await revs(`${"a".repeat(9000)}\0tail`)).same).toBe(false)
})

test("a diff follows the file, also when as many lines changed as before", async () => {
  const worktreePath = mkdtempSync(join(tmpdir(), "rove-shown-"))
  const ops = createDiffOps({} as BridgeApi, async (id) => ({ id, worktreePath }) as SerializedTask)
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: worktreePath })
  writeFileSync(join(worktreePath, "a.md"), "start\n")
  git("init", "-q")
  git("add", ".")
  git("commit", "-qm", "start")
  for (const text of ["first", "second"]) {
    writeFileSync(join(worktreePath, "a.md"), `${text}\n`)
    expect(JSON.stringify(await ops.diffFile("t1", "a.md", "working"))).toContain(text)
  }
})
