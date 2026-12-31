import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { FILE_READ_MAX_BYTES, readPreviewFile } from "@sma1lboy/rove-client/worktree/file-read.ts"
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
      version: (await readFilePart(tree, "docs/report.md", 0, 1)).version,
      base64: Buffer.from("# hi").toString("base64"),
    })
  })

  it("reads a file outside the worktree, by its path or through a link", async () => {
    symlinkSync(join(outside, "secret.md"), join(tree, "link.md"))
    for (const path of [join(outside, "secret.md"), "../outside/secret.md", "link.md"]) {
      const file = await readPreviewFile(tree, path)
      expect([Buffer.from(file.base64, "base64").toString(), file.outside]).toEqual(["secret", true])
    }
    expect(await refused("")).toBe("BAD_ARGS")
  })

  it("tells a page that a script in .git is not its own, also through a link", async () => {
    mkdirSync(join(tree, ".git"))
    writeFileSync(join(tree, ".git", "x.js"), "go()")
    symlinkSync(join(tree, ".git"), join(tree, "history"))
    for (const path of [".git/x.js", "history/x.js"]) expect((await readPreviewFile(tree, path)).outside).toBe(true)
  })

  it("reads the css, js and fonts a page uses, typed by the real file", async () => {
    writeFileSync(join(tree, "docs", "app.js"), "go()")
    expect((await readPreviewFile(tree, "docs/app.js")).mime).toBe("text/javascript")
    writeFileSync(join(tree, ".env"), "KEY=1")
    symlinkSync(join(tree, ".env"), join(tree, "env.js"))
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
