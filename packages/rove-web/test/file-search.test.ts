import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { SearchFile } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { jumpRanges } from "../src/browser/file-jump.ts"
import { folderRows, heldRows, splitFolder } from "../src/files/find-files.ts"
import { recentFiles, rememberFile } from "../src/files/recent-files.ts"
import {
  askSearch,
  editSearch,
  hitText,
  refreshSearch,
  resultRows,
  resumeSearch,
  stopSearch,
  textSearch,
} from "../src/files/text-search.ts"

const file = (path: string, ...lines: number[]): SearchFile => ({
  path,
  hits: lines.map((line) => ({ line, text: "charge", ranges: [[0, 6]] })),
})

interface Call {
  readonly op: string
  readonly args: Record<string, unknown>
  readonly send: (files: readonly SearchFile[]) => void
  readonly end: (reply: unknown) => void
  readonly fail: (err: unknown) => void
}

let calls: Call[] = []
const client = {
  request: (op: string, args: Record<string, unknown>, progress?: (line: string) => void) =>
    new Promise((end, fail) => calls.push({ op, args, send: (files) => progress?.(JSON.stringify(files)), end, fail })),
} as unknown as BridgeClient

const asked = async (n: number): Promise<Call> => {
  while (calls.filter((call) => call.op === "files.search").length < n) await Bun.sleep(5)
  return calls.filter((call) => call.op === "files.search")[n - 1] as Call
}
const stops = () => calls.filter((call) => call.op === "files.searchStop").map((call) => call.args.search)

beforeEach(() => {
  calls = []
})
afterEach(() => askSearch(client, "T", { query: "", regex: false, dir: null }))

describe("searching text in a session's files", () => {
  test("results show while the search still runs, and the count is final at the end", async () => {
    askSearch(client, "T", { query: "charge" })
    const call = await asked(1)
    call.send([file("a.ts", 1, 2)])
    call.send([file("a.ts", 9), file("b.ts", 3)])
    expect(textSearch("T")).toMatchObject({ state: "running", files: [file("a.ts", 1, 2, 9), file("b.ts", 3)] })
    call.end({ matches: 4, files: 2 })
    await Bun.sleep(0)
    expect(textSearch("T")).toMatchObject({ state: "done", end: { matches: 4, files: 2 } })
  })

  test("typing on ends the search before it, whose late results are dropped", async () => {
    askSearch(client, "T", { query: "char" })
    const old = await asked(1)
    askSearch(client, "T", { query: "charge" })
    expect(stops()).toEqual([old.args.search])
    old.send([file("old.ts", 1)])
    old.end({ matches: 1, files: 1 })
    const next = await asked(2)
    expect(next.args).toMatchObject({ query: "charge", matchCase: false })
    expect(textSearch("T").files).toEqual([])
    next.send([file("new.ts", 1)])
    expect(textSearch("T").files).toEqual([file("new.ts", 1)])
  })

  test("Stop keeps what was found; leaving stops the search and coming back runs it again", async () => {
    askSearch(client, "T", { query: "charge" })
    const first = await asked(1)
    first.send([file("a.ts", 1)])
    stopSearch(client, "T")
    expect(stops()).toEqual([first.args.search])
    expect(textSearch("T")).toMatchObject({ state: "done", end: { matches: 1, files: 1, stopped: true } })

    askSearch(client, "T", { wholeWord: true })
    const leave = resumeSearch(client, "T")
    const second = await asked(2)
    leave()
    expect(stops()).toEqual([first.args.search, second.args.search])
    resumeSearch(client, "T")
    expect((await asked(3)).args).toMatchObject({ query: "charge", wholeWord: true })
  })

  test("Stop before anything was found leaves no results of the earlier text", async () => {
    askSearch(client, "T", { query: "charge" })
    const first = await asked(1)
    first.send([file("a.ts", 1)])
    first.end({ matches: 1, files: 1 })
    askSearch(client, "T", { query: "refund" })
    stopSearch(client, "T")
    expect(textSearch("T")).toMatchObject({ state: "done", files: [], end: { matches: 0, files: 0, stopped: true } })
  })

  test("a search that breaks off keeps what was found and says why it is not all", async () => {
    askSearch(client, "T", { query: "charge" })
    const call = await asked(1)
    call.send([file("a.ts", 1, 2)])
    call.fail(new Error("the link dropped"))
    await Bun.sleep(0)
    expect(textSearch("T")).toMatchObject({ state: "done", files: [file("a.ts", 1, 2)], end: { matches: 2 } })
    expect(textSearch("T").error).toContain("the link dropped")
  })

  test("results follow the disk without going away, and the picked line stays picked", async () => {
    askSearch(client, "T", { query: "charge" })
    const first = await asked(1)
    first.send([file("b.ts", 3)])
    first.end({ matches: 1, files: 1 })
    await Bun.sleep(0)
    editSearch("T", { cursor: 1, took: 0 })
    refreshSearch(client, "T", true)
    const again = await asked(2)
    again.send([file("a.ts", 1)])
    expect(textSearch("T")).toMatchObject({ state: "done", files: [file("b.ts", 3)] })
    again.send([file("b.ts", 3)])
    again.end({ matches: 2, files: 2 })
    await Bun.sleep(0)
    expect(textSearch("T")).toMatchObject({ files: [file("a.ts", 1), file("b.ts", 3)], cursor: 3, end: { matches: 2 } })
  })

  test("the picked match stays picked when lines are added above it", async () => {
    const at = (line: number, text: string) => ({ line, text, ranges: [[0, 6]] as const })
    askSearch(client, "T", { query: "charge" })
    const first = await asked(1)
    first.send([{ path: "b.ts", hits: [at(30, "charge(a)"), at(40, "charge(b)")] }])
    first.end({ matches: 2, files: 1 })
    await Bun.sleep(0)
    editSearch("T", { cursor: 1, took: 0 })
    refreshSearch(client, "T", true)
    const again = await asked(2)
    again.send([
      { path: "b.ts", hits: [at(1, "charge(new)"), at(30, "charge(c)"), at(31, "charge(a)"), at(41, "charge(b)")] },
    ])
    again.end({ matches: 4, files: 1 })
    await Bun.sleep(0)
    expect(textSearch("T").cursor).toBe(3)
  })

  test("a slow search is not asked again at once, and one the reader stopped is left alone", async () => {
    askSearch(client, "T", { query: "charge" })
    const first = await asked(1)
    first.end({ matches: 0, files: 0 })
    await Bun.sleep(0)
    editSearch("T", { took: 60_000 })
    refreshSearch(client, "T", true)
    editSearch("T", { took: 0, end: { matches: 0, files: 0, stopped: true } })
    refreshSearch(client, "T", true)
    await Bun.sleep(10)
    expect(calls.filter((call) => call.op === "files.search")).toHaveLength(1)
  })

  test("clearing the field ends the search and its results", async () => {
    askSearch(client, "T", { query: "charge" })
    const call = await asked(1)
    call.send([file("a.ts", 1)])
    askSearch(client, "T", { query: "" })
    expect(stops()).toEqual([call.args.search])
    expect(textSearch("T")).toMatchObject({ state: "idle", files: [], end: null })
  })

  test("a folded file keeps its header only", () => {
    editSearch("T", { files: [file("a.ts", 1, 2), file("b.ts", 3)] })
    const rows = resultRows(textSearch("T").files, new Set(["a.ts"]))
    expect(rows.map((row) => (row.kind === "file" ? row.file.path : row.hit.line))).toEqual(["a.ts", "b.ts", 3])
  })

  test("a match far into a line is brought to its start, still marked", () => {
    const near = hitText({ line: 1, text: "    const charge = 1", ranges: [[10, 16]] })
    expect(near).toEqual({ text: "const charge = 1", ranges: [[6, 12]] })
    const wide = hitText({ line: 1, text: "这里有一个 needle。", ranges: [[6, 12]] }, 16)
    expect(wide).toEqual({ text: "…一个 needle。", ranges: [[4, 10]] })
    const far = hitText({ line: 1, text: `${"x".repeat(200)}charge`, ranges: [[200, 206]] })
    const [from, to] = far.ranges[0] as readonly [number, number]
    expect(far.text.slice(from, to)).toBe("charge")
    expect(far.text.length).toBeLessThan(40)
  })

  test.each([16, 24, 60])("the whole match fits a row %i characters wide", (room) => {
    const { text, ranges } = hitText({ line: 1, text: "export const area = refund(total)", ranges: [[20, 26]] }, room)
    const [from, to] = ranges[0] as readonly [number, number]
    expect(text.slice(from, to)).toBe("refund")
    expect(to).toBeLessThanOrEqual(room)
  })
})

describe("the words an opened file marks", () => {
  const line = `${"x".repeat(5_000)} charge(${"y".repeat(5_000)}`
  test("are found again in the whole line, however the result was cut", () => {
    const text = `…${line.slice(4_990, 5_100)}…`
    expect(jumpRanges({ line: 1, hit: { text, ranges: [[12, 18]] } }, line)).toEqual([{ from: 5_001, to: 5_007 }])
    expect(jumpRanges({ line: 1, hit: { text: "… charge", ranges: [[2, 8]] } }, "… charge")).toEqual([
      { from: 2, to: 8 },
    ])
  })
  test("are none once the line says something else", () => {
    expect(jumpRanges({ line: 1, hit: { text: "charge", ranges: [[0, 6]] } }, "refund")).toEqual([])
  })
  test("are the word at a column, and none past the end of the line", () => {
    expect(jumpRanges({ line: 1, column: 7 }, "const total = 1")).toEqual([{ from: 6, to: 11 }])
    expect(jumpRanges({ line: 1, column: 99 }, "const total = 1")).toEqual([])
    expect(jumpRanges({ line: 1 }, "const total = 1")).toEqual([])
  })
})

describe("finding a file to open", () => {
  test("only /, ~/ and ../ leave the session; picking a folder always browses", () => {
    expect(splitFolder("src/app", false)).toBeNull()
    expect(splitFolder("~tilde.ts", false)).toBeNull()
    expect(splitFolder("~/work/pay", false)).toEqual({ dir: "~/work/", rest: "pay" })
    expect(splitFolder("/etc/ho", false)).toEqual({ dir: "/etc/", rest: "ho" })
    expect(splitFolder("..", false)).toEqual({ dir: "..", rest: "" })
    expect(splitFolder("src/app", true)).toEqual({ dir: "src/", rest: "app" })
    expect(splitFolder("app", true)).toEqual({ dir: ".", rest: "app" })
  })

  test("a folder is entered and a file opens by its whole path, or its short one inside the session", () => {
    const listing = { typed: "~/work/", dir: "/h/work", files: [".git/", "api/", "todo.md"], root: "/h/work/api" }
    expect(folderRows(listing, "", false).map((row) => row.open)).toEqual(["~/work/api/", "/h/work/todo.md"])
    expect(folderRows(listing, ".g", false).map((row) => row.open)).toEqual(["~/work/.git/"])
    expect(folderRows(listing, "", true).map((row) => row.open)).toEqual(["~/work/api/"])
    const own = { typed: "/h/work/api/", dir: "/h/work/api", files: ["a.ts"], root: "/h/work/api" }
    expect(folderRows(own, "a", false).map((row) => row.open)).toEqual(["a.ts"])
  })

  test("a held list answers a typed name with changed files first, unless it was cut short", () => {
    const files = ["docs/read.md", "src/read.ts", "src/other.ts"]
    const open = (truncated: boolean) =>
      heldRows({ files, truncated }, "read", [], ["src/read.ts"]).map((row) => row.open)
    expect(open(false)).toEqual(["src/read.ts", "docs/read.md"])
    expect(open(true)).toEqual([])
  })

  test("the last file opened is first, once", () => {
    for (const path of ["a.ts", "b.ts", "a.ts"]) rememberFile("R", path)
    expect(recentFiles("R")).toEqual(["a.ts", "b.ts"])
  })
})
