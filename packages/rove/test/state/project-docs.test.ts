import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { HistoryFiles } from "@sma1lboy/rove-daemon/daemon/docs/history-index.ts"
import { ProjectDocs, docProject } from "@sma1lboy/rove-daemon/daemon/docs/project-docs.ts"
import { readTextAt, readTextFile, writeTextAt, writeTextFile } from "@sma1lboy/rove-daemon/text-file.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rove-docs-"))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const codeOf = (run: () => unknown): string => {
  try {
    run()
  } catch (err) {
    return (err as Error).name
  }
  return "no error"
}
const revOf = (rel: string) => readTextFile(root, rel)?.rev ?? null

test("a damaged stored version of a document is written again", () => {
  const files = new HistoryFiles(root)
  const rev = "a".repeat(64)
  files.keep(rev, "one")
  writeFileSync(join(files.dir, `${rev}.md`), Buffer.from([1, 0, 2]), { mode: 0o600 })
  files.keep(rev, "one")
  expect(readFileSync(join(files.dir, `${rev}.md`), "utf8")).toBe("one")
})

describe("writeTextFile", () => {
  test("saves over the version it was based on and hands back a newer one untouched", () => {
    writeFileSync(join(root, "a.md"), "one\r\ntwo")
    const base = revOf("a.md")
    expect(writeTextFile(root, "a.md", "\uFEFFone\r\nTWO\r\n", base)).toEqual({ rev: expect.any(String) })
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("\uFEFFone\r\nTWO\r\n")
    writeFileSync(join(root, "a.md"), "the agent's")
    expect(writeTextFile(root, "a.md", "mine", base)).toEqual({
      conflict: { text: "the agent's", rev: revOf("a.md") },
    })
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("the agent's")
    rmSync(join(root, "a.md"))
    expect(writeTextFile(root, "a.md", "mine", base)).toEqual({ conflict: null })
  })

  test("keeps the file's permissions", () => {
    writeFileSync(join(root, "run.sh"), "x")
    chmodSync(join(root, "run.sh"), 0o755)
    writeTextFile(root, "run.sh", "y", revOf("run.sh"))
    expect(statSync(join(root, "run.sh")).mode & 0o777).toBe(0o755)
  })

  test("saves a read-only file, says so, and leaves it read-only", () => {
    const path = join(root, "locked.md")
    writeFileSync(path, "x")
    chmodSync(path, 0o444)
    expect(writeTextFile(root, "locked.md", "y", "stale")).toMatchObject({ conflict: { text: "x" } })
    expect(writeTextFile(root, "locked.md", "y", revOf("locked.md"))).toMatchObject({ locked: true })
    expect(writeTextAt(path, "z", revOf("locked.md"))).toMatchObject({ locked: true })
    expect(readFileSync(path, "utf8")).toBe("z")
    expect(statSync(path).mode & 0o777).toBe(0o444)
  })

  test("a file of another account that only it may write is refused and left alone", () => {
    writeFileSync(join(root, "theirs.md"), "x")
    chmodSync(join(root, "theirs.md"), 0o444)
    const uid = process.getuid?.() ?? 0
    const other = vi.spyOn(process as { getuid: () => number }, "getuid").mockReturnValue(uid + 1)
    try {
      expect(codeOf(() => writeTextFile(root, "theirs.md", "y", revOf("theirs.md")))).toBe("NOT_ALLOWED")
    } finally {
      other.mockRestore()
    }
    expect(readFileSync(join(root, "theirs.md"), "utf8")).toBe("x")
  })

  test("never leaves its folder or touches .git", () => {
    const out = mkdtempSync(join(tmpdir(), "rove-docs-out-"))
    writeFileSync(join(out, "x.md"), "outside")
    mkdirSync(join(root, "sub/.git"), { recursive: true })
    symlinkSync(join(out, "x.md"), join(root, "link.md"))
    symlinkSync(out, join(root, "dir"))
    symlinkSync(join(out, "new.md"), join(root, "dangling.md"))
    const bad = ["../x.md", "a/../../x.md", join(out, "x.md"), "link.md", "dir/x.md", "dir/new.md", "dangling.md"]
    for (const rel of [...bad, "", ".git/config", "sub/.GIT/config", "C:\\x.md", "a\0.md"]) {
      expect(
        codeOf(() => writeTextFile(root, rel, "x", null)),
        rel,
      ).toBe("BAD_ARGS")
      expect(
        codeOf(() => readTextFile(root, rel)),
        rel,
      ).toBe("BAD_ARGS")
    }
    expect(readFileSync(join(out, "x.md"), "utf8")).toBe("outside")
    rmSync(out, { recursive: true })
  })

  test("says why it will not edit a file, and refuses to grow one past the limit", () => {
    writeFileSync(join(root, "bin"), Buffer.from([1, 0, 2]))
    writeFileSync(join(root, "latin"), Buffer.from([0x63, 0xe9]))
    writeFileSync(join(root, "big"), "x".repeat(11))
    expect(readTextFile(root, "bin", 10)?.readOnly).toBe("binary")
    expect(readTextFile(root, "latin", 10)?.readOnly).toBe("encoding")
    expect(readTextFile(root, "big", 10)?.readOnly).toBe("too-large")
    expect(codeOf(() => writeTextFile(root, "n", "x".repeat(11), null, { maxBytes: 10 }))).toBe("TOO_LARGE")
  })
})

describe("writeTextAt", () => {
  test("edits any file by absolute path, .git and linked files included, and still checks the version", () => {
    mkdirSync(join(root, ".git"))
    const config = join(root, ".git/config")
    writeFileSync(config, "a")
    symlinkSync(config, join(root, "link"))
    const rev = readTextAt(join(root, "link"))?.rev ?? null
    expect(writeTextAt(join(root, "link"), "b", rev)).toEqual({ rev: expect.any(String) })
    expect(readFileSync(config, "utf8")).toBe("b")
    expect(writeTextAt(config, "c", rev)).toMatchObject({ conflict: { text: "b" } })
    expect(codeOf(() => readTextAt("relative.md"))).toBe("BAD_ARGS")
    expect(readTextAt(join(root, "none/x"))).toBeNull()
  })
})

describe("ProjectDocs", () => {
  const a = { repo: "/work/app", repoId: "github.com/me/app" }

  test("every checkout of a project shares one folder, also after it gets or changes its remote", () => {
    const docs = new ProjectDocs(root)
    docs.create({ repo: "/work/app" }, "plan.md", "hi")
    expect(docs.list(a).docs.map((d) => d.name)).toEqual(["plan.md"])
    expect(docs.list(a).dir).toMatch(/\/docs\/app-[0-9a-f]{10}$/)
    expect(docs.list({ repo: "/elsewhere/copy", repoId: a.repoId }).docs).toHaveLength(1)
    expect(docs.list({ repo: "/work/app", repoId: "github.com/me/renamed" }).docs).toHaveLength(1)
    expect(docs.list({ repo: "/work/other", repoId: "github.com/me/other" }).docs).toEqual([])
    expect(codeOf(() => docProject({ repo: "/tmp/x", kind: "dir", noProject: true }))).toBe("DOC_NO_PROJECT")
  })

  test("only a plain .md name is a document", () => {
    const docs = new ProjectDocs(root)
    for (const name of ["../a.md", "/etc/a.md", "x/a.md", "x\\a.md", ".hidden.md", "a.txt", "a", "a.md ", "nul.md", ""])
      expect(
        codeOf(() => docs.write(a, name, "x", null)),
        name,
      ).toBe("DOC_BAD_NAME")
    docs.create(a, "计划.md")
    const { dir } = docs.list(a)
    writeFileSync(join(dir, "notes.txt"), "x")
    symlinkSync("/etc/hosts", join(dir, "hosts.md"))
    expect(docs.list(a).docs.map((d) => d.name)).toEqual(["计划.md"])
    expect(codeOf(() => docs.read(a, "hosts.md"))).toBe("BAD_ARGS")
    expect(codeOf(() => docs.write(a, "hosts.md", "x", null))).toBe("BAD_ARGS")
  })

  test("creating and renaming never replace a document, and a removed one comes back", () => {
    const docs = new ProjectDocs(root)
    docs.create(a, "a.md", "A")
    docs.create(a, "b.md", "B")
    expect(codeOf(() => docs.create(a, "a.md", "again"))).toBe("DOC_EXISTS")
    expect(codeOf(() => docs.rename(a, "a.md", "b.md"))).toBe("DOC_EXISTS")
    docs.rename(a, "a.md", "c.md")
    const { trash } = docs.remove(a, "c.md")
    expect(docs.read(a, "c.md")).toBeNull()
    expect(readFileSync(trash, "utf8")).toBe("A")
    docs.restore(a, trash)
    expect(docs.read(a, "c.md")).toMatchObject({ text: "A" })
  })
})
