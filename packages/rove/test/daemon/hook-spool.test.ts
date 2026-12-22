import { spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ensureRoveCliShim, roveCliShimScript } from "@sma1lboy/rove-core/engine/core/rove-cli-shim.ts"
import { activityHookAdapters } from "@sma1lboy/rove-core/engine/hooks/hook-adapter.ts"
import { HOOK_ENV_NAMES } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import {
  type HookRecord,
  HookSpool,
  hookSpoolDir,
  writeHookRecord,
} from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const HOOK = ["hook", "turn-start", "--engine", "claude", "--hook-version", "1"]
const hasZsh = existsSync("/bin/zsh") || existsSync("/usr/bin/zsh")

let home: string
let dir: string
let entry: string
const spools: HookSpool[] = []

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "hsp-"))
  dir = hookSpoolDir(home)
  mkdirSync(join(home, ".rove"))
  writeFileSync(join(home, ".rove", "daemon.pid"), `${process.pid}\n`)
  entry = join(home, "rove-run.js")
  writeFileSync(
    entry,
    "const fs = require('node:fs'); fs.appendFileSync(__dirname + '/cli', JSON.stringify(process.argv.slice(2)) + '\\n')\n",
  )
})

afterEach(async () => {
  for (const spool of spools.splice(0)) await spool.stop()
  vi.restoreAllMocks()
  rmSync(home, { recursive: true, force: true })
})

function startSpool(deliver: (record: HookRecord, at: number) => Promise<unknown>, timeoutMs?: number, watch = true) {
  const spool = new HookSpool(home, timeoutMs)
  spools.push(spool)
  return { spool, started: spool.start(deliver, "/d.sock", { watch }) }
}

function shim(): string {
  return join(ensureRoveCliShim(join(home, "bin"), [process.execPath, entry]), "rove")
}

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { PATH: "/usr/bin:/bin", HOME: home, ROVE_HOME_DIR: home, ...extra }
}

const cliRan = () => (existsSync(join(home, "cli")) ? readFileSync(join(home, "cli"), "utf8").trim().split("\n") : [])
const record = (name: string): HookRecord => ({ args: [name], cwd: "/w", env: {}, stdin: "" })
const spooled = () => readdirSync(dir).filter((name) => /^\d/.test(name))

describe.skipIf(!hasZsh)("an engine hook through the session's rove script", () => {
  test("reaches the daemon byte for byte without starting the CLI, in owner-only files", async () => {
    const got: HookRecord[] = []
    const { spool, started } = startSpool(async (r) => got.push(r))
    await started
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    const stdin = `${JSON.stringify({ prompt: `é🙂\\n${"漢字".repeat(60_000)}` })}\n`
    const args = [...HOOK, "--payload", '{"a": "x y\nz"}']
    const run = spawnSync(shim(), args, {
      env: env({ ROVE_TASK_ID: "T 1", ROVE_TAB_ID: "tab-1" }),
      cwd: "/",
      input: stdin,
    })
    expect(run.status).toBe(0)
    await spool.drain()
    expect(got).toHaveLength(1)
    expect(got[0]?.stdin === stdin).toBe(true)
    expect(got[0]).toMatchObject({ args: args.slice(1), cwd: "/", env: { ROVE_TASK_ID: "T 1", ROVE_TAB_ID: "tab-1" } })
    expect(cliRan()).toEqual([])
    expect(spooled()).toEqual([])
  })

  test("does not wait for a writer that leaves stdin open", async () => {
    const got: HookRecord[] = []
    const { spool, started } = startSpool(async (r) => got.push(r))
    await started
    const child = spawn(shim(), HOOK, { env: env(), stdio: ["pipe", "ignore", "ignore"] })
    child.stdin.write('{"prompt":"p"}')
    expect(await new Promise((resolve) => child.on("exit", resolve))).toBe(0)
    await spool.drain()
    expect(got.map((r) => r.stdin)).toEqual(['{"prompt":"p"}'])
  })

  const cases: [string, (() => void) | null, Record<string, string>?, string[]?][] = [
    ["no daemon ever ran", () => rmSync(dir, { recursive: true })],
    [
      "the daemon that read the spool died",
      () => {
        const dead = spawnSync("/usr/bin/true").pid
        writeFileSync(join(dir, "daemon"), `${dead}\n/d.sock\n`)
        writeFileSync(join(home, ".rove", "daemon.pid"), `${dead}\n`)
      },
    ],
    ["an older daemon took over", () => writeFileSync(join(home, ".rove", "daemon.pid"), "1\n")],
    ["the session is pinned to another daemon", null, { ROVE_DAEMON_SOCKET_PATH: "/other.sock" }],
    ["the spool cannot be written", () => chmodSync(dir, 0o500)],
    ["hook debugging is on", null, { ROVE_HOOK_DEBUG: "1" }],
    ["it is not an engine event", null, {}, ["hook", "cleanup"]],
  ]
  test.each(cases)("still runs the CLI when %s", async (_why, arrange, extra = {}, args = HOOK) => {
    await startSpool(async () => {}).started
    arrange?.()
    const run = spawnSync(shim(), args, { env: env(extra), input: "{}", encoding: "utf8" })
    if (existsSync(dir)) chmodSync(dir, 0o700)
    expect({ cli: cliRan(), stdout: run.stdout, stderr: run.stderr }).toEqual({
      cli: [JSON.stringify(args)],
      stdout: "",
      stderr: "",
    })
  })

  test("a machine without zsh keeps the plain sh script", () => {
    const path = join(home, "plain")
    writeFileSync(path, roveCliShimScript(home, [process.execPath, entry], null), { mode: 0o755 })
    expect(readFileSync(path, "utf8")).toMatch(/^#!\/bin\/sh\nif \[ -x /)
    spawnSync(path, HOOK, { env: env(), input: "{}" })
    expect(cliRan()).toEqual([JSON.stringify(HOOK)])
  })
})

describe("the daemon's hook spool", () => {
  test("a backlog is delivered in event order, once, before a drain asked for at boot returns", async () => {
    await writeHookRecord(record("second"), 2_000_000, dir)
    await writeHookRecord(record("first"), 1_999_999.5, dir)
    await writeHookRecord(record("third"), 10_000_000, dir)
    const got: [string | undefined, number][] = []
    const spool = new HookSpool(home)
    spools.push(spool)
    const drained = spool.drain().then(() => got.length)
    await spool.start(async (r, at) => got.push([r.args[0], at]), "/d.sock")
    expect(await drained).toBe(3)
    expect(got.map(([name]) => name)).toEqual(["first", "second", "third"])
    expect(got[1]?.[1]).toBe(2_000_000)
    await spool.stop()
    const again: string[] = []
    await startSpool(async (r) => again.push(r.args[0] ?? "")).started
    expect(again).toEqual([])
  })

  test("a bad, failing or stuck event does not hold back the next one", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true)
    await writeHookRecord(record("throws"), 1_000, dir)
    await writeHookRecord(record("hangs"), 2_000, dir)
    writeFileSync(join(dir, "3.000-1"), "garbage")
    await writeHookRecord(record("fine"), 4_000, dir)
    const got: string[] = []
    await startSpool(async (r) => {
      if (r.args[0] === "throws") throw new Error("no")
      if (r.args[0] === "hangs") await new Promise(() => {})
      got.push(r.args[0] ?? "")
    }, 20).started
    expect(got).toEqual(["fine"])
  })

  test("an event is picked up when the file watcher never fires", async () => {
    const got: string[] = []
    await startSpool(async (r) => got.push(r.args[0] ?? ""), undefined, false).started
    await writeHookRecord(record("polled"), Date.now(), dir)
    await vi.waitFor(() => expect(got).toEqual(["polled"]), { timeout: 5_000 })
  })

  test("stopping withdraws the invitation and handles what already arrived", async () => {
    const got: string[] = []
    const { spool, started } = startSpool(async (r) => got.push(r.args[0] ?? ""), undefined, false)
    await started
    expect(readFileSync(join(dir, "daemon"), "utf8")).toBe(`${process.pid}\n/d.sock\n`)
    await writeHookRecord(record("last"), Date.now(), dir)
    await spool.stop()
    expect(got).toEqual(["last"])
    expect(existsSync(join(dir, "daemon"))).toBe(false)
  })

  test("carries every environment variable an adapter uses to spot an unattended session", () => {
    const read = new Set<string>()
    const probe = new Proxy({}, { get: (_t, name) => void read.add(String(name)) }) as NodeJS.ProcessEnv
    for (const adapter of activityHookAdapters()) adapter.isUnattendedSession?.(probe)
    expect(read.size).toBeGreaterThan(0)
    expect([...read].filter((name) => !(HOOK_ENV_NAMES as readonly string[]).includes(name))).toEqual([])
  })
})
