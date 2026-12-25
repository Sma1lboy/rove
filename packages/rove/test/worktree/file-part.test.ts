import { randomBytes } from "node:crypto"
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FILE_PART_MAX_BYTES, readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { readPartOver } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { overShell } from "./limited/over-shell.ts"

let base: string
let tree: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-file-part-"))
  tree = join(base, "tree")
  mkdirSync(join(tree, "dir.mp4"), { recursive: true })
  writeFileSync(join(tree, "clip.mp4"), "0123456789")
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const text = async (path: string, offset?: number, length?: number) => {
  const part = await readFilePart(tree, path, offset, length)
  return [Buffer.from(part.base64, "base64").toString(), part.size, part.mime]
}

describe("readFilePart", () => {
  it("reads the asked range, stops at the end and returns nothing past it", async () => {
    expect(await text("clip.mp4", 2, 3)).toEqual(["234", 10, "video/mp4"])
    expect(await text("clip.mp4", 8, 100)).toEqual(["89", 10, "video/mp4"])
    expect(await text("clip.mp4", 50, 5)).toEqual(["", 10, "video/mp4"])
    expect(await text("clip.mp4")).toEqual(["0123456789", 10, "video/mp4"])
  })

  it("never returns more than one part, however much is asked", async () => {
    writeFileSync(join(tree, "big.csv"), Buffer.alloc(FILE_PART_MAX_BYTES + 9))
    const part = await readFilePart(tree, "big.csv", 0, 1e9)
    expect(Buffer.from(part.base64, "base64").length).toBe(FILE_PART_MAX_BYTES)
    expect(part.size).toBe(FILE_PART_MAX_BYTES + 9)
  })

  it.skipIf(process.platform === "win32")("reads any part of a file over a shell", async () => {
    const all = randomBytes(140_000)
    const file = join(tree, "big")
    writeFileSync(file, all)
    for (const [offset, length] of [
      [0, 10],
      [65_535, 2],
      [65_536, 1],
      [65_537, 70_000],
      [139_990, 50],
    ] as const) {
      const { bytes } = await readPartOver(overShell, file, "it", { offset, length })
      expect(bytes.equals(all.subarray(offset, offset + length)), `${offset}+${length}`).toBe(true)
    }
  })

  it("says when the file changed between two parts", async () => {
    writeFileSync(join(tree, "log.jsonl"), "{}\n")
    const before = await readFilePart(tree, "log.jsonl")
    appendFileSync(join(tree, "log.jsonl"), "{}\n")
    expect((await readFilePart(tree, "log.jsonl")).version).not.toBe(before.version)
  })

  it("reads any file of the owner's, by an absolute path too", async () => {
    writeFileSync(join(base, "notes"), "outside")
    expect(await text(join(base, "notes"))).toEqual(["outside", 7, "application/octet-stream"])
  })

  it("names what it cannot read", async () => {
    const code = (path: string) => readFilePart(tree, path).catch((err: { code?: string }) => err.code)
    expect(await code("gone.mp4")).toBe("NOT_FOUND")
    expect(await code("dir.mp4")).toBe("NOT_PREVIEWABLE")
    expect(await code("")).toBe("BAD_ARGS")
  })
})
