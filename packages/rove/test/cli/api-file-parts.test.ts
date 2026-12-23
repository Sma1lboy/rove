import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import type { FileText } from "@sma1lboy/rove-client/worktree/file-text.ts"
import type { DiskText, TextWrite } from "@sma1lboy/rove-daemon/text-file.ts"
import { beforeEach, describe, expect, it } from "vitest"
import { FakeClient, stubRuntime } from "./api-handler-fixtures.ts"

let worktree: string
beforeEach(() => {
  worktree = mkdtempSync(join(tmpdir(), "rove-parts-"))
})
const client = new FakeClient({ "task.get": () => ({ task: { id: "t1", worktreePath: worktree } }) })
const ask = <T>(verb: string, ...args: string[]) =>
  invokeVerb(verb, ["--task-id=t1", "--path=a.txt", ...args], { client, runtime: stubRuntime() }) as Promise<T>
const read = async (...args: string[]) =>
  (await ask<FileText>("worktree-text", ...args)).file as DiskText & { more?: true }
const save = (...args: string[]) => ask<TextWrite & { staged: string }>("worktree-write", ...args)
const full = () => join(worktree, "a.txt")
const LONG = "0123456\r\n".repeat(700_000)

describe("a long text", () => {
  it("is read in parts that add up, only when asked for in parts", async () => {
    writeFileSync(full(), LONG)
    expect(await read()).toMatchObject({ text: "", readOnly: "too-large" })
    const first = await read("--from=0")
    expect(first.more).toBe(true)
    const second = await read(`--from=${first.text.length}`)
    expect(second).toMatchObject({ rev: first.rev })
    expect(second.more).toBeUndefined()
    expect(first.text + second.text === LONG).toBe(true)
  })

  it("that keeps changing is read to its end as it was at the start", async () => {
    writeFileSync(full(), LONG)
    const first = await read("--from=0")
    writeFileSync(full(), `${LONG}one more line`)
    const second = await read(`--from=${first.text.length}`, `--known=${first.rev}`)
    expect(first.text + second.text === LONG).toBe(true)
    expect(second.more).toBeUndefined()
    const later = await read(`--from=${first.text.length}`, `--known=${first.rev}`)
    expect(later.rev).not.toBe(first.rev)
  })

  it("is saved in parts, and nothing is on disk before the last one", async () => {
    writeFileSync(full(), "old")
    const { rev } = await read("--from=0")
    const { staged } = await save("--text=one\r\n", "--more")
    await save("--text=two\n", "--more", `--staged=${staged}`, "--offset=5")
    expect(readdirSync(worktree)).toEqual(["a.txt"])
    expect(readFileSync(full(), "utf8")).toBe("old")
    await save("--text=three", `--staged=${staged}`, "--offset=9", `--base=${rev}`)
    expect(readFileSync(full(), "utf8")).toBe("one\r\ntwo\nthree")
    expect(readdirSync(worktree)).toEqual(["a.txt"])
  })

  it("is compared with the disk after the last part, so of two windows the later one is told", async () => {
    writeFileSync(full(), "old")
    const { rev } = await read("--from=0")
    const mine = await save("--text=mine ", "--more")
    const theirs = await save("--text=theirs ", "--more")
    await save("--text=1", `--staged=${theirs.staged}`, "--offset=7", `--base=${rev}`)
    const late = await save("--text=2", `--staged=${mine.staged}`, "--offset=5", `--base=${rev}`)
    expect(late).toMatchObject({ conflict: { text: "theirs 1" } })
    expect(readFileSync(full(), "utf8")).toBe("theirs 1")
  })

  it("with a part missing or sent twice is not saved", async () => {
    writeFileSync(full(), "old")
    const { rev } = await read("--from=0")
    const { staged } = await save("--text=one", "--more")
    const end = ["--text=three", `--staged=${staged}`, `--base=${rev}`]
    await expect(save(...end, "--offset=6")).rejects.toMatchObject({ code: "STAGED_GONE" })
    await expect(save(...end, "--offset=3")).rejects.toMatchObject({ code: "STAGED_GONE" })
    expect(readFileSync(full(), "utf8")).toBe("old")
  })

  it("on disk that conflicts is not sent back cut short", async () => {
    writeFileSync(full(), LONG)
    const { conflict } = (await save("--text=x", "--base=other")) as { conflict: DiskText }
    expect(conflict).toMatchObject({ text: "", readOnly: "too-large", rev: (await read("--from=0")).rev })
  })

  it("is not read again while it stays the same, and is when it changes", async () => {
    writeFileSync(full(), LONG)
    const { rev } = await read("--from=0")
    const again = () => ask<FileText>("worktree-text", "--from=0", `--known=${rev}`)
    expect((await again()).file).toBe("unchanged")
    writeFileSync(full(), LONG.replace("0", "X"))
    expect((await again()).file).toMatchObject({ more: true })
  })
})

describe("a file in another encoding", () => {
  const gbk = Buffer.from("b3c7cad00d0a78", "hex")

  it("opens once its encoding is picked and keeps every other byte", async () => {
    writeFileSync(full(), gbk)
    expect((await read("--from=0")).readOnly).toBe("encoding")
    const disk = await read("--from=0", "--encoding=gb18030")
    expect(disk).toMatchObject({ text: "城市\r\nx", encoding: "gb18030" })
    await save(`--text=${disk.text}`, `--base=${disk.rev}`, "--encoding=gb18030")
    expect(readFileSync(full()).equals(gbk)).toBe(true)
    await save(`--text=${disk.text}中`, `--base=${disk.rev}`, "--encoding=gb18030")
    expect(readFileSync(full()).toString("hex")).toBe(`${gbk.toString("hex")}d6d0`)
  })

  it("is never replaced by UTF-8, nor by text its encoding lacks", async () => {
    writeFileSync(full(), Buffer.from("caf\xe9", "latin1"))
    const { rev } = await read("--from=0", "--encoding=windows-1252")
    await expect(save("--text=x", `--base=${rev}`)).rejects.toMatchObject({ code: "FILE_NOT_TEXT" })
    await expect(save("--text=城", `--base=${rev}`, "--encoding=windows-1252")).rejects.toMatchObject({
      code: "NOT_IN_ENCODING",
      message: "windows-1252 has no 城",
    })
    expect(readFileSync(full(), "latin1")).toBe("caf\xe9")
  })

  it("is recognized when it has a UTF-16 mark, and read as UTF-8 once it is UTF-8", async () => {
    writeFileSync(full(), Buffer.from("\uFEFFa\r\n城", "utf16le"))
    const disk = await read("--from=0")
    expect(disk).toMatchObject({ text: "\uFEFFa\r\n城", encoding: "utf-16le" })
    expect((await read()).readOnly).toBe("binary")
    writeFileSync(full(), "城市")
    expect(await read("--from=0", "--encoding=gb18030")).toEqual({ text: "城市", rev: expect.any(String) })
  })
})
