import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  FILE_PART_MAX_BYTES,
  FILE_READ_MAX_BYTES,
  readFilePart,
  readPreviewFile,
} from "@sma1lboy/rove-client/worktree/file-read.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let base: string
let tree: string
let outside: string

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "rove-file-read-")))
  tree = join(base, "tree")
  outside = join(base, "outside")
  mkdirSync(join(tree, "docs"), { recursive: true })
  mkdirSync(outside)
  writeFileSync(join(tree, "docs", "report.md"), "# hi")
  writeFileSync(join(outside, "secret.md"), "secret")
  writeFileSync(join(tree, "notes.txt"), "plain")
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const refused = async (rel: string): Promise<string | undefined> =>
  readPreviewFile(tree, rel).then(
    () => undefined,
    (err: { code?: string }) => err.code,
  )

describe("readPreviewFile", () => {
  it("returns an allowlisted file's bytes with its type", async () => {
    const file = await readPreviewFile(tree, "docs/report.md")
    expect(file).toEqual({
      path: "docs/report.md",
      mime: "text/markdown",
      size: 4,
      base64: Buffer.from("# hi").toString("base64"),
    })
  })

  it("refuses a path that is absolute, climbs out, or is empty", async () => {
    expect(await refused(join(outside, "secret.md"))).toBe("BAD_ARGS")
    expect(await refused("../outside/secret.md")).toBe("BAD_ARGS")
    expect(await refused("docs/../../outside/secret.md")).toBe("BAD_ARGS")
    expect(await refused("")).toBe("BAD_ARGS")
  })

  it("refuses a symlink that points out of the worktree, file or directory", async () => {
    symlinkSync(join(outside, "secret.md"), join(tree, "link.md"))
    symlinkSync(outside, join(tree, "linkdir"))
    expect(await refused("link.md")).toBe("BAD_ARGS")
    expect(await refused("linkdir/secret.md")).toBe("BAD_ARGS")
  })

  it("reads the css, js and fonts a page uses, with the same confinement", async () => {
    writeFileSync(join(tree, "docs", "app.js"), "go()")
    expect((await readPreviewFile(tree, "docs/app.js")).mime).toBe("text/javascript")
    writeFileSync(join(outside, "secret.js"), "secret")
    symlinkSync(join(outside, "secret.js"), join(tree, "link.js"))
    writeFileSync(join(tree, ".env"), "KEY=1")
    symlinkSync(join(tree, ".env"), join(tree, "env.js"))
    expect(await refused("link.js")).toBe("BAD_ARGS")
    expect(await refused("env.js")).toBe("NOT_PREVIEWABLE")
  })

  it("follows a symlink that stays inside, typed by its target", async () => {
    symlinkSync(join(tree, "docs", "report.md"), join(tree, "alias.png"))
    const file = await readPreviewFile(tree, "alias.png")
    expect(file.mime).toBe("text/markdown")
  })

  it("refuses a type it cannot preview, a missing file, a directory and an over-cap file", async () => {
    expect(await refused("notes.txt")).toBe("NOT_PREVIEWABLE")
    expect(await refused("nope.md")).toBe("NOT_FOUND")
    mkdirSync(join(tree, "dir.md"))
    expect(await refused("dir.md")).toBe("NOT_PREVIEWABLE")
    writeFileSync(join(tree, "big.pdf"), Buffer.alloc(FILE_READ_MAX_BYTES + 1))
    expect(await refused("big.pdf")).toBe("TOO_LARGE")
    writeFileSync(join(tree, "edge.pdf"), Buffer.alloc(FILE_READ_MAX_BYTES))
    expect((await readPreviewFile(tree, "edge.pdf")).size).toBe(FILE_READ_MAX_BYTES)
  })
})

describe("readFilePart", () => {
  const text = async (offset?: number, length?: number) => {
    const part = await readFilePart(tree, "clip.mp4", offset, length)
    return [Buffer.from(part.base64, "base64").toString(), part.size]
  }

  it("reads the asked range, stops at the end and returns nothing past it", async () => {
    writeFileSync(join(tree, "clip.mp4"), "0123456789")
    expect(await text(2, 3)).toEqual(["234", 10])
    expect(await text(8, 100)).toEqual(["89", 10])
    expect(await text(50, 5)).toEqual(["", 10])
    expect(await text()).toEqual(["0123456789", 10])
  })

  it("never returns more than one part, however much is asked", async () => {
    writeFileSync(join(tree, "big.csv"), Buffer.alloc(FILE_PART_MAX_BYTES + 9))
    const part = await readFilePart(tree, "big.csv", 0, 1e9)
    expect(Buffer.from(part.base64, "base64").length).toBe(FILE_PART_MAX_BYTES)
    expect(part.size).toBe(FILE_PART_MAX_BYTES + 9)
  })

  it("says when the file changed between two parts", async () => {
    writeFileSync(join(tree, "log.jsonl"), "{}\n")
    const before = await readFilePart(tree, "log.jsonl")
    appendFileSync(join(tree, "log.jsonl"), "{}\n")
    expect((await readFilePart(tree, "log.jsonl")).version).not.toBe(before.version)
  })

  it("keeps the same confinement and type list", async () => {
    writeFileSync(join(outside, "clip.mp4"), "secret")
    symlinkSync(join(outside, "clip.mp4"), join(tree, "out.mp4"))
    const code = (rel: string) => readFilePart(tree, rel).catch((err: { code?: string }) => err.code)
    expect(await code("out.mp4")).toBe("BAD_ARGS")
    expect(await code("../outside/clip.mp4")).toBe("BAD_ARGS")
    expect(await code("notes.txt")).toBe("NOT_PREVIEWABLE")
    expect(await code("gone.mp4")).toBe("NOT_FOUND")
  })
})
