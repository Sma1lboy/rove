import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  SEARCH_LIMIT,
  type SearchFile,
  mergeSearchFiles,
} from "@sma1lboy/rove-core/lib/pure/files/text-search-result.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { type DaemonServer, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setInbound } from "../../src/cli/api/inbound.ts"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness, fakeOrchestrator, waitFor } from "./harness.ts"

let hub: DaemonHarness
let machine: DaemonServer
let far: string
let worktreePath: string

type Runtime = typeof daemonRuntime

async function boot(runtime: Runtime = daemonRuntime): Promise<void> {
  const task = {
    id: "01FAR",
    title: "far",
    repo: "/srv/repo",
    branch: "b",
    worktreePath,
    kind: "task",
  } as unknown as Task
  hub = await bootDaemonHarness()
  addMachine("narwhal", { host: "narwhal", auth: { kind: "key" } })
  const socketPath = localDaemonSocketPath("narwhal", hub.dir, { host: "narwhal" })
  mkdirSync(dirname(socketPath), { recursive: true })
  machine = await startDaemonServer(
    () => fakeOrchestrator({ listTasks: () => [task], getTask: (id: string) => (id === task.id ? task : undefined) }),
    {
      runtime,
      socketPath,
      pidPath: join(far, "daemon.pid"),
      homeDir: far,
      updatePollMs: 0,
      autoTitlePollMs: 0,
      prStatusPollMs: 0,
      uiPrefsDebounceMs: 0,
      keybindingsDebounceMs: 0,
      worktreeChangesTickMs: 0,
      transcriptActivityTickMs: 0,
    },
  )
}

function fakeGrep(script: string): { pid(): number; alive(): boolean } {
  const bin = join(far, "bin")
  const pidFile = join(far, "pid")
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim()
  mkdirSync(bin)
  writeFileSync(
    join(bin, "git"),
    `#!/bin/sh\ncase " $* " in *" grep "*) echo $$ > "${pidFile}"; ${script};; esac\nexec "${real}" "$@"\n`,
  )
  chmodSync(join(bin, "git"), 0o755)
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`)
  const pid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0)
  const alive = () => {
    try {
      return pid() > 0 && process.kill(pid(), 0)
    } catch {
      return false
    }
  }
  return { pid, alive }
}

const LINE = String.raw`src/a.ts\0%d\0001\0needle %d\n`

function search(opts: { progress?: boolean; stop?: AbortController } = {}) {
  let found: readonly SearchFile[] = []
  const batches: number[] = []
  const reply = forwardVerb(
    requireMachine("narwhal"),
    "worktree-search",
    { "task-id": "01FAR", query: "needle" },
    undefined,
    {
      signal: opts.stop?.signal,
      ...(opts.progress === false
        ? {}
        : {
            progress: (batch) => {
              batches.push(Date.now())
              found = mergeSearchFiles(found, batch as readonly SearchFile[])
            },
          }),
    },
  )
  return { reply, batches, found: () => found }
}

const hitCount = (files: readonly SearchFile[]) => files.reduce((sum, { hits }) => sum + hits.length, 0)

beforeEach(() => {
  far = mkdtempSync(join(tmpdir(), "rove-progress-"))
  worktreePath = join(far, "wt")
  mkdirSync(worktreePath)
  execFileSync("git", ["init", "-q", worktreePath])
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await machine.close()
  await hub.close()
  rmSync(far, { recursive: true, force: true })
})

test("hits from another machine arrive while it still searches, then the totals without them", async () => {
  await boot()
  fakeGrep(`printf '${LINE}' 1 1; sleep 1; printf '${LINE}' 2 2; exit 0`)
  const { reply, found } = search()
  expect(await waitFor(() => hitCount(found()) === 1, 10_000)).toBe(true)
  expect(await Promise.race([reply, Promise.resolve("searching")])).toBe("searching")
  expect(await reply).toMatchObject({ ok: true, result: { files: [], matches: 2, fileCount: 1 } })
  expect(found()).toMatchObject([{ path: "src/a.ts", hits: [{ line: 1 }, { line: 2 }] }])
}, 30_000)

test("a machine on an older Rove answers once, with every hit in the answer", async () => {
  const { invokeApi } = daemonRuntime as Required<Runtime>
  await boot({
    ...daemonRuntime,
    invokeApi: (verb, params, socket, route) => invokeApi(verb, params, socket, { ...route, progress: undefined }),
  })
  writeFileSync(join(worktreePath, "a.ts"), "needle\n")
  const { reply, batches } = search()
  expect(await reply).toMatchObject({ ok: true, result: { files: [{ path: "a.ts" }], matches: 1 } })
  expect(batches).toEqual([])
}, 30_000)

test("an older Rove that does not ask for hits early is sent none", async () => {
  await boot()
  writeFileSync(join(worktreePath, "a.ts"), "needle\n")
  const client = new RoveDaemonClient(localDaemonSocketPath("narwhal", hub.dir, { host: "narwhal" }))
  await client.connect()
  const events: string[] = []
  client.on("*", ({ name }) => void events.push(name))
  const ask = (more: object) =>
    client.request("api.invoke", {
      verb: "worktree-search",
      params: { "task-id": "01FAR", query: "needle" },
      forwarded: true,
      ...more,
    })
  const whole = { ok: true, result: { files: [{ path: "a.ts" }], matches: 1 } }
  expect(await ask({})).toMatchObject(whole)
  expect(await ask({ progress: true, once: "k1" })).toMatchObject(whole)
  expect(await ask({ progress: true, once: "k1" })).toMatchObject(whole)
  expect(events).not.toContain("api.progress")
  expect(await ask({ progress: true })).toMatchObject({ ok: true, result: { files: [], matches: 1 } })
  expect(events).toContain("api.progress")
  client.close()
}, 30_000)

test("a machine that keeps callers inside the worktree sends its hits once, after checking them", async () => {
  await boot()
  setInbound("terminals", false)
  writeFileSync(join(worktreePath, "a.ts"), "needle\n")
  const { reply, batches } = search()
  expect(await reply).toMatchObject({ ok: true, result: { files: [{ path: "a.ts" }], matches: 1 } })
  expect(batches).toEqual([])
}, 30_000)

test("the limit and the long-line cut are those of one answer, and git stops at the limit", async () => {
  await boot()
  for (let n = 0; n < 30; n++)
    writeFileSync(join(worktreePath, `${n}.ts`), `${"x".repeat(900)} needle ${"y".repeat(900)}\n`.repeat(100))
  const { reply, found } = search()
  const streamed = await reply
  const once = await search({ progress: false }).reply
  expect(streamed).toMatchObject({ ok: true, result: { truncated: true } })
  expect(hitCount(found())).toBe(SEARCH_LIMIT)
  expect(found()).toEqual((once as unknown as { result: { files: unknown } }).result.files)
  expect(found()[0]?.hits[0]?.text.length).toBeLessThan(310)
}, 30_000)

test.each([
  ["reaching the limit", `i=0; while :; do i=$((i+1)); printf "f$i\\0001\\0001\\0needle\\n"; done`, false],
  ["stopping halfway", `printf '${LINE}' 1 1; exec sleep 60`, true],
])(
  "%s leaves no git process on the other machine",
  async (_name, script, stopIt) => {
    await boot()
    const git = fakeGrep(script)
    const stop = new AbortController()
    const { reply, found, batches } = search({ stop })
    expect(await waitFor(() => hitCount(found()) > 0, 10_000)).toBe(true)
    if (stopIt) {
      expect(git.alive()).toBe(true)
      stop.abort()
      expect(await reply).toMatchObject({ ok: false })
    } else {
      expect(await reply).toMatchObject({ ok: true, result: { truncated: true, matches: SEARCH_LIMIT } })
      expect(batches.length).toBeLessThan(200)
    }
    expect(await waitFor(() => !git.alive(), 5_000)).toBe(true)
  },
  30_000,
)
