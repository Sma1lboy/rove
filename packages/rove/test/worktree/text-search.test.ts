import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SearchFile, SearchOptions } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { listFiles } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { searchText, searchTextOnce } from "@sma1lboy/rove-core/worktree/text-search.ts"
import { beforeAll, describe, expect, test } from "vitest"

let repo: string
const put = (root: string, path: string, text: string | Buffer) => {
  mkdirSync(join(root, path, ".."), { recursive: true })
  writeFileSync(join(root, path), text)
}
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd })

async function run(query: string, opts: Partial<SearchOptions> = {}, root = repo) {
  const batches: (readonly SearchFile[])[] = []
  const end = await searchText(root, { query, ...opts }, (batch) => void batches.push(batch))
  const files = new Map<string, SearchFile["hits"][number][]>()
  for (const file of batches.flat()) files.set(file.path, [...(files.get(file.path) ?? []), ...file.hits])
  return { end, batches, files, paths: [...files.keys()] }
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "rove-text-search-"))
  git(repo, "init", "-q")
  put(repo, ".gitignore", "ignored/\n")
  put(repo, "ignored/a.ts", "needle\n")
  put(repo, "src/a.ts", "first\nconst Needle = needle + 1\n")
  put(repo, "src/b.ts", "needles\r\n")
  put(repo, "src/deep/c 中文.md", "前面 foo中bar 后面\n(a+b)\n")
  put(repo, "src/ansi.txt", "\u001b[31mred\u001b[m needle\n")
  put(repo, "bin.dat", Buffer.from([0, 1, 2, ...Buffer.from("needle")]))
  put(repo, "min.js", `${"x".repeat(5_000)}needle${"y".repeat(5_000)}\n`)
  git(repo, "add", "src/a.ts", ".gitignore")
  symlinkSync("/etc", join(repo, "out"))
})

describe("searchText", () => {
  test("finds tracked and untracked text with line, column and match ranges, and leaves out ignored and binary files", async () => {
    const { paths, files } = await run("needle")
    expect(paths.sort()).toEqual(["min.js", "src/a.ts", "src/ansi.txt", "src/b.ts"])
    expect(files.get("src/a.ts")).toEqual([
      {
        line: 2,
        text: "const Needle = needle + 1",
        ranges: [
          [6, 12],
          [15, 21],
        ],
      },
    ])
    expect(files.get("src/b.ts")).toEqual([{ line: 1, text: "needles", ranges: [[0, 6]] }])
  })

  test("case, whole word and regex narrow it", async () => {
    expect((await run("Needle", { matchCase: true })).paths).toEqual(["src/a.ts"])
    expect((await run("needle", { wholeWord: true })).paths).not.toContain("src/b.ts")
    expect((await run("(a+b)")).paths).toEqual(["src/deep/c 中文.md"])
    expect((await run("nee\\w+s$", { regex: true })).paths).toEqual([])
    expect((await run("^const\\s+\\w+", { regex: true })).files.get("src/a.ts")?.[0]?.ranges).toEqual([[0, 12]])
  })

  test("one regex dot is one Chinese character", async () => {
    const { files } = await run("foo.bar", { regex: true })
    expect(files.get("src/deep/c 中文.md")?.[0]).toEqual({ line: 1, text: "前面 foo中bar 后面", ranges: [[3, 10]] })
  })

  test("a long line is cut around its match", async () => {
    const hit = (await run("needle")).files.get("min.js")?.[0]
    expect(hit?.text.length).toBeLessThan(400)
    const [from, to] = hit?.ranges[0] ?? [0, 0]
    expect(hit?.text.slice(from, to)).toBe("needle")
  })

  test("a query that looks like a flag is text", async () => {
    expect((await run("--open-files-in-pager=touch pwned")).end).toEqual({ matches: 0, files: 0 })
  })

  test("a broken regex says what is wrong with it", async () => {
    await expect(run("foo(", { regex: true })).rejects.toMatchObject({ code: "BAD_PATTERN" })
    await expect(run("a\nb")).rejects.toMatchObject({ code: "BAD_PATTERN" })
  })

  test("it stops at the limit and says so, and counts what one file has left", async () => {
    const root = mkdtempSync(join(tmpdir(), "rove-text-search-many-"))
    git(root, "init", "-q")
    put(root, "a.txt", "hit\n".repeat(300))
    put(root, "b.txt", "hit\n".repeat(300))
    const all = await run("hit", {}, root)
    expect(all.files.get("a.txt")).toHaveLength(100)
    const left = all.batches.flat().filter((f) => f.path === "a.txt")
    expect(left.reduce((sum, f) => sum + (f.more ?? 0), 0)).toBe(200)
    expect(all.end).toEqual({ matches: 600, files: 2 })
    expect((await run("hit", { limit: 50 }, root)).end).toMatchObject({ truncated: true })
    const once = await searchTextOnce(root, { query: "hit" })
    expect(once.found.map((f) => [f.path, f.hits.length, f.more])).toEqual([
      ["a.txt", 100, 200],
      ["b.txt", 100, 200],
    ])
  })

  test("aborting ends it at once", async () => {
    const stop = new AbortController()
    stop.abort()
    expect(await searchText(repo, { query: "needle" }, () => {}, stop.signal)).toEqual({
      matches: 0,
      files: 0,
      stopped: true,
    })
  })

  test("a folder that is not a repository is searched too, without node_modules or files behind links", async () => {
    const root = mkdtempSync(join(tmpdir(), "rove-text-search-plain-"))
    put(root, "a/b.txt", "needle\n")
    put(root, "a/node_modules/c.txt", "needle\n")
    symlinkSync(join(repo, "src"), join(root, "link"))
    expect((await run("needle", {}, root)).paths).toEqual(["a/b.txt"])
  })
})

test("a session opened on a subfolder lists and finds paths relative to that folder", async () => {
  expect(await listFiles(join(repo, "src"))).toContain("deep/c 中文.md")
  expect((await run("needle", {}, join(repo, "src"))).paths.sort()).toEqual(["a.ts", "ansi.txt", "b.ts"])
})
