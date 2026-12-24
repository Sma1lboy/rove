import { execFileSync } from "node:child_process"
import { mkdtempSync, statSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { worktreeTurnDiff } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { takeCheckpoint } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import * as content from "@sma1lboy/rove-core/worktree/content.ts"
import { statusFiles } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { loadFileContent, loadPreviewData, unifiedDiffFiles } from "@sma1lboy/rove-core/worktree/preview-core.ts"
import { searchTextOnce } from "@sma1lboy/rove-core/worktree/text-search.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { grepFileText } from "../../src/tui/panes/filetree/search.ts"

const MB = 1024 * 1024
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })

let repo: string
const put = (name: string, head: string, size = head.length) => {
  writeFileSync(join(repo, name), head)
  truncateSync(join(repo, name), size)
}

const read = { total: 0, now: 0, most: 0, printed: 0, held: 0 }
let growing: ((path: string) => void) | undefined

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "rove-large-"))
  git(repo, "init", "-q")
  git(repo, "commit", "-q", "--allow-empty", "-m", "start")
  Object.assign(read, { total: 0, now: 0, most: 0, printed: 0, held: 0 })
  growing = undefined
  const { readFile, run } = LocalExecHost.prototype
  vi.spyOn(LocalExecHost.prototype, "readFile").mockImplementation(async function (
    this: LocalExecHost,
    path,
    maxBytes,
  ) {
    growing?.(path)
    const { size } = statSync(path)
    read.total += size
    read.now += size
    read.most = Math.max(read.most, read.now)
    if (size > 100 * MB) {
      read.now -= size
      return null
    }
    const text = await readFile.call(this, path, maxBytes)
    if (text !== null) read.held = Math.max(read.held, text.length)
    read.now -= size
    return text
  })
  vi.spyOn(LocalExecHost.prototype, "run").mockImplementation(async function (this: LocalExecHost, argv, opts) {
    const result = await run.call(this, argv, opts)
    read.printed = Math.max(read.printed, result.stdout.length)
    return result
  })
})
afterEach(() => vi.restoreAllMocks())

test("a very large new file is listed without a line count and never read", async () => {
  put("long.wav", "RIFF", 2048 * MB)
  put("notes.md", "one\ntwo\n")
  const rows = await statusFiles(repo)
  expect(rows.map((row) => [row.path, row.status, row.added])).toEqual([
    ["long.wav", "?", undefined],
    ["notes.md", "?", 2],
  ])
  expect(read.total).toBe(8)
})

test("many new files are counted, a bounded amount of them in memory at once", async () => {
  for (let i = 0; i < 80; i++) put(`part-${i}.txt`, `${"x".repeat(1023)}\n`.repeat(1024))
  const rows = await statusFiles(repo)
  expect(rows).toHaveLength(80)
  expect(rows.every((row) => row.added === 1024)).toBe(true)
  expect(read.most).toBeLessThanOrEqual(32 * MB)
})

test("a file that grows after its size was taken is not read whole", async () => {
  put("run.log", "started\n".repeat(2000))
  growing = (path) => truncateSync(path, 90 * MB)
  expect((await statusFiles(repo)).map((row) => [row.path, row.added])).toEqual([["run.log", undefined]])
  put("run.log", "started\n".repeat(2000))
  expect(await loadFileContent(repo, "run.log")).toMatchObject({
    kind: "error",
    message: expect.stringContaining("64 MB"),
  })
  expect(read.held).toBe(0)
})

test("opening a very large file says what it is without reading it", async () => {
  put("long.wav", "RIFF\0", 2048 * MB)
  put("server.log", "started\n".repeat(2000), 2048 * MB)
  expect(await loadFileContent(repo, "long.wav")).toEqual({ kind: "binary", image: false, sizeBytes: 2048 * MB })
  expect(await loadFileContent(repo, "server.log")).toMatchObject({
    kind: "error",
    message: expect.stringContaining("64 MB"),
  })
  expect(read.total).toBe(0)
})

test("all changes and a turn's changes name large new text without holding it", async () => {
  put("dump.sql", "insert;\n".repeat(2 * MB))
  put("trace.txt", "line\n".repeat(300_000))
  const notes = (data: { kind: string; text?: string }) =>
    unifiedDiffFiles(data.text ?? "").map((file) => [file.path, file.note?.kind])
  expect(notes(await loadPreviewData(repo, "."))).toEqual([
    ["dump.sql", "unlisted"],
    ["trace.txt", "large"],
  ])
  const deps = {
    async runGit(exec: LocalExecHost, args: readonly string[], opts: { cwd: string; env?: Record<string, string> }) {
      return exec.run(["git", ...args], opts)
    },
  }
  put("dump.sql", "insert;\n".repeat(900_000))
  await takeCheckpoint(deps as never, new LocalExecHost(), repo, "T1")
  expect(notes(await worktreeTurnDiff(repo, "T1", "."))).toEqual([
    ["dump.sql", "large"],
    ["trace.txt", "large"],
  ])
  expect(read.printed).toBeLessThan(MB)
})

test("both searches leave a very large file out, and find a match deep in a long line", async () => {
  put("server [1].log", "needle\n".repeat(2000), 200 * MB)
  put("-old  1.log", "needle\n".repeat(2000), 200 * MB)
  put("one-line.json", `${"x".repeat(3 * MB)}needle${"y".repeat(3 * MB)}\nneedle after\n`)
  const { found, end } = await searchTextOnce(repo, { query: "needle" })
  expect(found.map((file) => file.path)).toEqual(["one-line.json"])
  expect(end).toEqual({ matches: 2, files: 1, tooLarge: 2 })
  const [deep, after] = found[0]?.hits ?? []
  const [from, to] = deep?.ranges[0] ?? []
  expect(deep?.text.slice(from, to)).toBe("needle")
  expect(deep?.text).toMatch(/^…x+needley+…$/)
  expect(after).toEqual({ line: 2, text: "needle after", ranges: [[0, 6]] })
  expect(await grepFileText(repo, "needle")).toEqual(["one-line.json"])
})

test("typing on waits for no new look at the files, and a large file made meanwhile is soon left out too", async () => {
  put("notes.md", "needle\n")
  const looks = () => vi.mocked(LocalExecHost.prototype.run).mock.calls.filter(([argv]) => argv[0] === "sh").length
  const now = vi.spyOn(Date, "now")
  const at = Date.now()
  await searchTextOnce(repo, { query: "need" })
  await searchTextOnce(repo, { query: "needl" })
  expect(looks()).toBe(1)
  put("late.log", "needle\n".repeat(2000), 200 * MB)
  now.mockReturnValue(at + 6_000)
  await searchTextOnce(repo, { query: "nothing" })
  await vi.waitFor(async () => {
    const { found, end } = await searchTextOnce(repo, { query: "needle" })
    expect([found.map((file) => file.path), end.tooLarge]).toEqual([["notes.md"], 1])
  })
  expect(looks()).toBe(2)
})

test("a folder without Git leaves a very large file out too", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-large-plain-"))
  writeFileSync(join(dir, "a.md"), "needle\n")
  writeFileSync(join(dir, "big.log"), "needle\n")
  truncateSync(join(dir, "big.log"), 200 * MB)
  const { found, end } = await searchTextOnce(dir, { query: "needle" })
  expect([found.map((file) => file.path), end.tooLarge]).toEqual([["a.md"], 1])
})

test("sizes on another computer come in one call, whatever the names are", async () => {
  put("a b.txt", "12345")
  put("c.txt", "1")
  class Far extends LocalExecHost {
    override readonly isRemote = true as never
  }
  const far = new Far()
  const sizes = await content.worktreeFileSizes(repo, ["a b.txt", "gone", "c.txt"], { execForPath: () => far })
  expect(sizes).toEqual([5, null, 1])
  expect(far.run).toHaveBeenCalledTimes(1)
})
