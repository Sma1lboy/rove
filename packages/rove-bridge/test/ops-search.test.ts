import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SearchEnd } from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { createListing } from "../src/ops/files/listing.ts"
import { type SearchLocal, createSearchOps } from "../src/ops/files/search.ts"
import type { BridgeApi, OpContext } from "../src/ops/types.ts"
import { BridgeError } from "../src/transport/protocol.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

type Verbs = Record<string, (argv: readonly string[]) => unknown>

function apiOf(verbs: Verbs, far: readonly string[] = []) {
  const calls: { name: string; argv: readonly string[] }[] = []
  const api: BridgeApi = {
    async verb<T>(name: string, argv: readonly string[]) {
      calls.push({ name, argv })
      const answer = verbs[name]
      if (!answer) throw new Error(`unexpected verb ${name}`)
      return answer(argv) as T
    },
    rpc: async () => {
      throw new Error("no rpc")
    },
    machineOf: (id) => (far.includes(id) ? "deck" : undefined),
  }
  return { api, calls }
}

const here: Verbs = {
  "get-task": () => ({ task: { worktreePath: "/wt/t1" } }),
  "worktree-diff": () => ({ files: [{ path: "lib/index.ts" }] }),
}

function setup(files: () => string[], search?: SearchLocal, ignored: () => Promise<string[]> = async () => []) {
  let now = 0
  let listed = 0
  const list = createListing({
    listFiles: async () => {
      listed++
      return files()
    },
    now: () => now,
  })
  const listIgnored = createListing({ listFiles: ignored, now: () => now, flags: ["--ignored"] })
  const ops = createSearchOps(list, listIgnored, () => now, search)
  const run = (op: string, args: Record<string, unknown>, ctx: OpContext) =>
    ops[op]?.run({ taskId: "t1", ...args }, ctx) as Promise<unknown>
  const pass = (ms: number) => {
    now += ms
  }
  return { ops, run, listed: () => listed, pass }
}

describe("files.find", () => {
  test("ranks by name, with opened and changed files first", async () => {
    const { run } = setup(() => ["app/index.ts", "lib/index.ts", "web/index.ts", "README.md"])
    const { api } = apiOf(here)
    expect(await run("files.find", { query: "index", recent: ["web/index.ts"], ignored: true }, { api })).toEqual({
      hits: [{ path: "web/index.ts", recent: true }, { path: "lib/index.ts", changed: true }, { path: "app/index.ts" }],
      total: 4,
    })
  })

  test("a file made a moment ago is found: no match reads the list again, but not on every key", async () => {
    let files = ["old.ts"]
    const { run, listed, pass } = setup(() => files)
    const { api } = apiOf(here)
    await run("files.find", { query: "old" }, { api })
    files = ["old.ts", "brand-new.ts"]
    expect(await run("files.find", { query: "brand" }, { api })).toMatchObject({ hits: [{ path: "brand-new.ts" }] })
    expect(listed()).toBe(2)
    await run("files.find", { query: "zzz" }, { api })
    expect(listed()).toBe(2)
    pass(3_000)
    await run("files.find", { query: "zzz" }, { api })
    expect(listed()).toBe(3)
  })

  test("a mistyped name is forgiven only when nothing matches as typed, ignored files included", async () => {
    const { run } = setup(
      () => ["src/long.ts"],
      undefined,
      async () => ["lnog.log"],
    )
    const { api } = apiOf(here)
    expect(await run("files.find", { query: "lnog" }, { api })).toMatchObject({ hits: [{ path: "lnog.log" }] })
    expect(await run("files.find", { query: "lnog.ts" }, { api })).toMatchObject({ hits: [{ path: "src/long.ts" }] })
  })

  test("typing before the list is read again waits for it instead of saying there is no such file", async () => {
    const reads: ((files: string[]) => void)[] = []
    const list = createListing({ listFiles: () => new Promise((done) => reads.push(done)), now: () => 0 })
    const ops = createSearchOps(
      list,
      async () => ({ files: [], key: "" }),
      () => 0,
    )
    const find = (args: object) =>
      ops["files.find"]?.run({ taskId: "t1", ...args }, { api: apiOf(here).api }) as Promise<unknown>
    const until = async (count: number) => {
      while (reads.length < count) await Bun.sleep(1)
    }
    const seen = find({ query: "old" })
    await until(1)
    reads[0]?.(["old.ts"])
    await seen
    const opened = find({ query: "", refresh: true })
    await until(2)
    const typed = find({ query: "brand" })
    await Bun.sleep(5)
    reads[1]?.(["old.ts", "brand-new.ts"])
    expect(await typed).toMatchObject({ hits: [{ path: "brand-new.ts" }] })
    await opened
    expect(reads).toHaveLength(2)
  })

  test("a session on another machine is listed there once and ranked here", async () => {
    const { run } = setup(() => {
      throw new Error("read here")
    })
    const { api, calls } = apiOf({ ...here, "worktree-files": () => ({ files: ["far.ts"] }) }, ["t1"])
    expect(await run("files.find", { query: "far" }, { api })).toMatchObject({ hits: [{ path: "far.ts" }] })
    await run("files.find", { query: "fa" }, { api })
    expect(calls.filter((c) => c.name === "worktree-files").map((c) => c.argv)).toEqual([
      ["--task-id=t1", "--ignored"],
      ["--task-id=t1"],
    ])
  })

  test("files Git ignores come after the others, and never hold the others up", async () => {
    let answer: (files: string[]) => void = () => {}
    const slow = new Promise<string[]>((resolve) => {
      answer = resolve
    })
    const { run } = setup(
      () => ["docs/env.md", "a.ts"],
      undefined,
      () => slow,
    )
    const { api } = apiOf({ ...here, "worktree-diff": () => ({ files: [] }) })
    const find = (args: Record<string, unknown>) => run("files.find", args, { api })
    expect(await find({ query: "env", refresh: true })).toEqual({
      hits: [{ path: "docs/env.md" }],
      total: 2,
      more: true,
    })
    const whole = find({ query: "env", ignored: true })
    const only = find({ query: "secret" })
    answer([".env", "dist/secret.js"])
    expect(await whole).toEqual({ hits: [{ path: "docs/env.md" }, { path: ".env" }], total: 4 })
    expect(await only).toMatchObject({ hits: [{ path: "dist/secret.js" }] })
    expect(await find({ query: "", recent: [".env"], ignored: true })).toMatchObject({
      hits: [{ path: ".env", recent: true }],
    })
  })

  test("an older Rove on another machine that cannot list ignored files still finds the others", async () => {
    const { run } = setup(() => [])
    const verbs: Verbs = {
      ...here,
      "worktree-files": (argv) => {
        if (argv.includes("--ignored")) throw new BridgeError("BAD_FLAG", "unknown flag --ignored")
        return { files: ["far.ts"] }
      },
    }
    const { api } = apiOf(verbs, ["t1"])
    expect(await run("files.find", { query: "far", ignored: true }, { api })).toEqual({
      hits: [{ path: "far.ts" }],
      total: 1,
    })
  })
})

function heldSearch() {
  const live: AbortSignal[] = []
  let release: () => void = () => {}
  const search: SearchLocal = (_root, _opts, onBatch, signal) =>
    new Promise<SearchEnd>((resolve) => {
      if (!signal) throw new Error("a search always gets a signal")
      live.push(signal)
      onBatch([{ path: "a.ts", hits: [{ line: 1, text: "hit", ranges: [[0, 3]] }] }])
      release = () => resolve({ matches: 1, files: 1 })
      signal.addEventListener("abort", () => resolve({ matches: 0, files: 0, stopped: true }))
    })
  return { search, live, release: () => release() }
}

const settled = () => Bun.sleep(5)

describe("files.search", () => {
  test("sends results while it runs, and stopping it ends the git process", async () => {
    const held = heldSearch()
    const { run } = setup(() => [], held.search)
    const { api } = apiOf(here)
    const lines: string[] = []
    const reply = run("files.search", { search: "s1", query: "hit" }, { api, progress: (line) => lines.push(line) })
    await settled()
    expect(lines.map((line) => JSON.parse(line)[0].path)).toEqual(["a.ts"])
    expect(await run("files.searchStop", { search: "s1" }, { api })).toEqual({ stopped: true })
    expect(await reply).toEqual({ matches: 0, files: 0, stopped: true })
    expect(held.live[0]?.aborted).toBe(true)
    expect(await run("files.searchStop", { search: "s1" }, { api })).toEqual({ stopped: false })
  })

  test("two run at once; the third waits, and one stopped while waiting never starts", async () => {
    const held = heldSearch()
    const { run } = setup(() => [], held.search)
    const { api } = apiOf(here)
    const all = ["s1", "s2", "s3", "s4"].map((search) => run("files.search", { search, query: "hit" }, { api }))
    await settled()
    expect(held.live).toHaveLength(2)
    await run("files.searchStop", { search: "s3" }, { api })
    expect(await all[2]).toMatchObject({ stopped: true })
    await run("files.searchStop", { search: "s1" }, { api })
    await settled()
    expect(held.live).toHaveLength(3)
    for (const search of ["s2", "s4"]) await run("files.searchStop", { search }, { api })
    await Promise.all(all)
  })

  test("another machine searches its own files; an older Rove there says so", async () => {
    const { run } = setup(() => [])
    const files = [{ path: "far.ts", hits: [] }]
    const { api, calls } = apiOf({ "worktree-search": () => ({ files, matches: 3, fileCount: 1, truncated: true }) }, [
      "t1",
    ])
    const lines: string[] = []
    const args = { search: "s1", query: "--x", regex: true }
    expect(await run("files.search", args, { api, progress: (line) => lines.push(line) })).toEqual({
      matches: 3,
      files: 1,
      truncated: true,
    })
    expect(lines).toEqual([JSON.stringify(files)])
    expect(calls).toEqual([{ name: "worktree-search", argv: ["--task-id=t1", "--query=--x", "--regex"] }])
  })

  test("stopping a search on another machine hangs up on it", async () => {
    const { run } = setup(() => [])
    let asked: AbortSignal | undefined
    const api: BridgeApi = {
      ...apiOf({}, ["t1"]).api,
      verb: (_name, _argv, _machine, _once, signal) =>
        new Promise((_, reject) => {
          asked = signal
          signal?.addEventListener("abort", () => reject(new BridgeError("MACHINE_NO_ANSWER", "hung up")))
        }),
    }
    const reply = run("files.search", { search: "s1", query: "x" }, { api })
    await settled()
    await run("files.searchStop", { search: "s1" }, { api })
    expect(await reply).toEqual({ matches: 0, files: 0, stopped: true })
    expect(asked?.aborted).toBe(true)
  })

  test("another folder of the same computer is searched and listed, and its full path comes back", async () => {
    const asked: unknown[] = []
    const { run } = setup(
      () => [],
      async (root, { dir }) => {
        asked.push([root, dir])
        return { matches: 0, files: 0 }
      },
    )
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "rove-search-dir-")))
    writeFileSync(join(dir, "a.md"), "")
    const { api } = apiOf(here)
    expect(await run("files.search", { search: "s1", query: "x", dir }, { api })).toMatchObject({ dir })
    expect(asked).toEqual([["/wt/t1", dir]])
    expect(await run("files.browse", { dir: `${dir}/` }, { api })).toEqual({ dir, files: ["a.md"], root: "/wt/t1" })
    await expect(run("files.browse", { dir: join(dir, "nope") }, { api })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })

  test("closing the page stops its searches", async () => {
    const held = heldSearch()
    const { ops } = setup(() => [], held.search)
    const h = start({ areaOps: ops, api: apiOf(here).api })
    const page = await connect(h.url, AUTH)
    void page.call("files.search", { taskId: "t1", search: "s1", query: "hit" })
    while (held.live.length === 0) await settled()
    page.ws.close()
    while (!held.live[0]?.aborted) await settled()
    expect(held.live[0]?.aborted).toBe(true)
  })
})
