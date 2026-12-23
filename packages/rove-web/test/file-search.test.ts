import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { SearchFile } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import type { BridgeClient } from "../src/bridge.ts"
import { folderRows, splitFolder } from "../src/files/find-files.ts"
import { recentFiles, rememberFile } from "../src/files/recent-files.ts"
import {
  askSearch,
  editSearch,
  hitText,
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
    const far = hitText({ line: 1, text: `${"x".repeat(200)}charge`, ranges: [[200, 206]] })
    const [from, to] = far.ranges[0] as readonly [number, number]
    expect(far.text.slice(from, to)).toBe("charge")
    expect(far.text.length).toBeLessThan(40)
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

  test("the last file opened is first, once", () => {
    for (const path of ["a.ts", "b.ts", "a.ts"]) rememberFile("R", path)
    expect(recentFiles("R")).toEqual(["a.ts", "b.ts"])
  })
})
