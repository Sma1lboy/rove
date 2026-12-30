import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { expect, matching } from "./steps.ts"
import { type Core, breakDaemon, published, putBuild, stamped } from "./versions/cores.ts"
import { World, alive, until } from "./versions/world.ts"

const { values } = parseArgs({ options: { only: { type: "string" }, cores: { type: "string" }, app: { type: "string" } } })
const CORES = values.cores ?? realpathSync.native(mkdtempSync(join(tmpdir(), "rove-cores-")))
mkdirSync(CORES, { recursive: true })
const PUBLISHED = ["0.9.300", "0.9.340", "0.9.356", "0.9.357"]
const FULL = "0.9.900"
const NEXT = "0.9.901"
const OLDER = "0.9.899"

const copyOf = (core: Core, at: string): Core => {
  mkdirSync(at, { recursive: true })
  cpSync(join(core.dir, "../../.."), at, { recursive: true, verbatimSymlinks: true })
  const dir = join(at, "node_modules/@sma1lboy/rove")
  return { ...core, dir, argv: [process.execPath, join(dir, "dist/cli/rove.js")] }
}

async function kept(w: World, core: Core, run: () => Promise<void>): Promise<void> {
  const session = await w.session(core)
  const pty = w.pid("pty")
  const beat = w.beat()
  await run()
  expect(alive(session), "the session's process is the same one").toBe(true)
  expect(w.pid("pty"), "the PTY host is the same one").toBe(pty)
  await until("the session to go on", () => w.beat() !== beat)
}

const version = (w: World, core: Core) => w.daemon(core)?.version
const taken = (w: World) => w.log("client.log").split("\n").filter((line) => line.includes("[take-over]"))

const cases: Record<string, () => Promise<void>> = {}

for (const old of PUBLISHED)
  cases[`a newer window takes the daemon of ${old}`] = () =>
    inWorld(async (w) => {
      const before = published(CORES, old)
      const now = stamped(CORES, FULL)
      const window = await w.open(before)
      await kept(w, before, async () => {
        await w.open(now)
        expect(version(w, now)).toBe(FULL)
        expect(w.starts()).toEqual([old, FULL])
        expect(window.child.exitCode, "the older window stays open").toBeNull()
        expect(JSON.parse(w.cli(before, ["api", "list"])).tasks, "the older CLI still works").toHaveLength(1)
        w.cli(before, ["daemon", "restart"])
        expect(version(w, now), "the older CLI's restart changes nothing").toBe(FULL)
      })
    })

cases["one-shot commands of a newer Rove take nothing over"] = () =>
  inWorld(async (w) => {
    const before = published(CORES, "0.9.357")
    await w.open(before)
    const now = stamped(CORES, FULL)
    for (const args of [["api", "list"], ["daemon", "status"], ["doctor"]]) w.cli(now, args)
    expect(version(w, now)).toBe("0.9.357")
  })

cases["two windows at once: one take-over"] = () =>
  inWorld(async (w) => {
    const before = published(CORES, "0.9.357")
    await w.open(before)
    const now = stamped(CORES, FULL)
    await kept(w, before, async () => {
      await Promise.all([w.open(now), w.open(now), w.open(now)])
      expect(w.starts()).toEqual(["0.9.357", FULL])
    })
  })

cases["two newer versions at once: the newest has it in the end"] = () =>
  inWorld(async (w) => {
    const before = published(CORES, "0.9.357")
    await w.open(before)
    const [a, b] = [stamped(CORES, FULL), stamped(CORES, NEXT)]
    await kept(w, before, async () => {
      await Promise.all([w.open(a), w.open(b)])
      expect(version(w, b)).toBe(NEXT)
      expect(w.starts().length, "at most one start per version").toBeLessThanOrEqual(3)
    })
  })

cases["no daemon: an older command starts the newest Rove this home had"] = () =>
  inWorld(async (w) => {
    const now = stamped(CORES, FULL)
    const older = stamped(CORES, OLDER)
    const window = await w.open(now)
    await window.close()
    w.cli(now, ["daemon", "stop"])
    await until("the daemon to stop", () => w.pid("daemon") === null)
    w.cli(older, ["api", "list"])
    expect(version(w, now)).toBe(FULL)
    w.cli(now, ["daemon", "stop"])
    await w.open(older)
    expect(version(w, now)).toBe(FULL)
    expect(w.starts()).toEqual([FULL, FULL, FULL])
  })

cases["npm replaces the files under a running daemon"] = () =>
  inWorld(async (w) => {
    const mine = copyOf(stamped(CORES, FULL), join(w.root, "npm"))
    const older = stamped(CORES, OLDER)
    await w.open(mine)
    await kept(w, mine, async () => {
      const aside = `${mine.dir}.aside`
      renameSync(mine.dir, aside)
      await w.open(older)
      await Bun.sleep(7_000)
      expect(version(w, older), "an older window that opens in between takes nothing").toBe(FULL)
      const built = JSON.parse(readFileSync(join(import.meta.dirname, "../../rove/package.json"), "utf8")).version
      cpSync(aside, mine.dir, { recursive: true })
      putBuild(mine.dir, built, NEXT)
      await w.open(mine)
      expect(version(w, older)).toBe(NEXT)
      expect(w.starts()).toEqual([FULL, NEXT])
    })
  })

cases["the daemon's Rove is uninstalled: after a minute what is left takes over and says so"] = () =>
  inWorld(async (w) => {
    const mine = copyOf(stamped(CORES, FULL), join(w.root, "npm"))
    const older = stamped(CORES, OLDER)
    await w.open(mine)
    await kept(w, older, async () => {
      renameSync(mine.dir, `${mine.dir}.uninstalled`)
      await w.open(older)
      await Bun.sleep(50_000)
      expect(version(w, older), "not before the minute is over").toBe(FULL)
      await until("the older one to take over", () => version(w, older) === OLDER, 60_000)
    })
    await until("a line about it", () => taken(w).at(-1)?.includes(`"kind":"led","version":"${OLDER}","from":"${FULL}"`))
  })

cases["a Rove that does not start gives the previous one back, once"] = () =>
  inWorld(async (w) => {
    const before = published(CORES, "0.9.357")
    const broken = copyOf(stamped(CORES, NEXT), join(w.root, "broken"))
    breakDaemon(broken)
    await w.open(before)
    await kept(w, before, async () => {
      await w.open(broken)
      expect(version(w, before)).toBe("0.9.357")
      expect(taken(w).at(-1)).toContain('"kind":"failed"')
      expect(existsSync(join(w.state, "daemon.failed"))).toBe(true)
      const daemon = w.pid("daemon")
      await w.open(broken)
      expect(w.pid("daemon"), "the second window does not try again").toBe(daemon)
      await w.open(stamped(CORES, "0.9.902"))
      expect(version(w, before), "a newer one does").toBe("0.9.902")
    })
  })

cases["npx, a session and a held home take nothing over"] = () =>
  inWorld(async (w) => {
    const before = stamped(CORES, FULL)
    const now = stamped(CORES, NEXT)
    await w.open(before)
    const daemon = w.pid("daemon")
    await w.open(copyOf(now, join(w.root, "_npx/1234")))
    await w.open(now, { ROVE_TASK_ID: "someone" })
    writeFileSync(join(w.state, "hold"), JSON.stringify({ version: FULL, invocation: w.daemon(before)?.invocation }))
    await w.open(now)
    expect(w.pid("daemon")).toBe(daemon)
    rmSync(join(w.state, "hold"))
    await w.open(now)
    expect(version(w, now)).toBe(NEXT)
  })

cases["a hold that names no core: no window takes over, and the home's own service still moves on"] = () =>
  inWorld(async (w) => {
    const [first, next] = [stamped(CORES, OLDER), stamped(CORES, FULL)]
    mkdirSync(w.state, { recursive: true })
    const hold = JSON.stringify({ version: "preview", invocation: [] })
    writeFileSync(join(w.state, "hold"), hold)
    w.serve(first)
    await until("the service's daemon", () => version(w, first) === OLDER)
    await kept(w, first, async () => {
      const window = await w.open(stamped(CORES, NEXT))
      expect(version(w, first)).toBe(OLDER)
      await window.close()
      for (const [core, env] of [[next, {}], [first, { ROVE_DAEMON_SPAWN_REASON: "explicit-restart" }]] as const) {
        w.cli(core, ["daemon", "stop"])
        await until("the daemon to stop", () => w.pid("daemon") === null)
        w.serve(core, env)
        await until(`the service on ${core.version}`, () => version(w, core) === core.version)
      }
    })
    expect(readFileSync(join(w.state, "hold"), "utf8")).toBe(hold)
  })

function windowsTree(pid: number | undefined): string {
  const list = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress"
  const all = JSON.parse(spawnSync("powershell", ["-NoProfile", "-Command", list], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout) as {
    ProcessId: number
    ParentProcessId: number
    CommandLine: string | null
  }[]
  const under = (one: number | undefined): string[] =>
    all.flatMap((p) => (p.ParentProcessId === one && p.ProcessId !== one ? [p.CommandLine ?? "", ...under(p.ProcessId)] : []))
  return under(pid).join("\n")
}

const runs = (pid: number | undefined) =>
  process.platform === "win32"
    ? windowsTree(pid)
    : spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout
const hello = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(3_000) })).ok

cases["an older window runs on the daemon's Rove, from the start and while it is open"] = () =>
  inWorld(async (w) => {
    const [older, now, next] = [stamped(CORES, OLDER), stamped(CORES, FULL), stamped(CORES, NEXT)]
    const first = await w.open(older)
    expect(version(w, older)).toBe(OLDER)
    await kept(w, older, async () => {
      await w.open(now)
      await until("the open window to follow", () => runs(first.child.pid).includes(now.dir), 60_000)
      await until("its page to answer again", () => first.said().split("open: ").length > 2)
      expect(await hello(first.url), "at the same address").toBe(true)
      const later = await w.open(older)
      expect(runs(later.child.pid)).toContain(now.dir)
      const alone = await w.open(older, { ROVE_NO_FOLLOW: "1" })
      expect(runs(alone.child.pid)).not.toContain(now.dir)
      await w.open(next)
      await until("both to follow again", () => [first, later].every((one) => runs(one.child.pid).includes(next.dir)), 60_000)
      expect(w.starts()).toEqual([OLDER, FULL, NEXT])
    })
  })

if (process.platform !== "win32")
  cases["an older terminal window runs on the daemon's Rove"] = () =>
    inWorld(async (w) => {
      const [older, now] = [stamped(CORES, OLDER), stamped(CORES, FULL)]
      await w.open(now)
      let screen = ""
      const tui = Bun.spawn([...older.argv], {
        cwd: w.project,
        env: { ...w.env, TERM: "xterm-256color" },
        terminal: { cols: 110, rows: 30, data: (_terminal, data) => (screen += Buffer.from(data).toString()) },
      })
      await until("the terminal window to run on the newer Rove", () => runs(tui.pid).includes(now.dir))
      await until("its first frame", () => screen.includes("rove"))
      expect(screen).not.toContain("OLDER WINDOW")
      expect(version(w, now)).toBe(FULL)
      tui.kill()
      await tui.exited
    })

cases["a source checkout neither takes nor is taken"] = () =>
  inWorld(async (w) => {
    const now = stamped(CORES, NEXT)
    const source: Core = {
      version: "source",
      dir: "",
      argv: [process.execPath, "--conditions=browser", join(import.meta.dirname, "../../rove/src/cli/rove.ts")],
    }
    const window = await w.open(source)
    const daemon = w.pid("daemon")
    const newer = await w.open(now)
    expect(w.pid("daemon")).toBe(daemon)
    await window.close()
    await newer.close()
    w.cli(now, ["daemon", "stop"])
    const old = published(CORES, "0.9.300")
    w.cli(old, ["daemon", "restart"])
    await w.open(source)
    expect(version(w, now)).toBe("0.9.300")
  })

cases["work in flight is not cut off"] = () =>
  inWorld(async (w) => {
    const before = stamped(CORES, FULL)
    const now = stamped(CORES, NEXT)
    await w.open(before)
    const client = new RoveDaemonClient(join(w.state, "daemon.sock"))
    const prompt = client.request("ui.prompt", { title: "still here?", timeoutMs: 20_000 }).then(
      () => "answered",
      (err: Error) => err.message,
    )
    await w.open(now)
    await Bun.sleep(6_000)
    expect(version(w, now)).toBe(FULL)
    const ended = await prompt
    client.close()
    console.log(`the request ended with: ${ended}`)
    await until("the take-over once nothing is in flight", () => version(w, now) === NEXT, 20_000)
  })

const app = values.app
if (app)
  cases["Rove Desktop in front"] = () =>
    inWorld(async (w) => {
      const before = published(CORES, "0.9.357")
      const now = stamped(CORES, FULL)
      await w.open(before)
      await kept(w, before, async () => {
        const windows = process.platform === "win32"
        const bin = join(w.root, windows ? "rove.cmd" : "rove")
        for (const core of [now, stamped(CORES, OLDER)]) {
        const argv = core.argv.map((arg) => `"${arg}"`).join(" ")
        writeFileSync(bin, windows ? `@${argv} %*\r\n` : `#!/bin/sh\nexec ${argv} "$@"\n`, { mode: 0o755 })
        const shot = join(w.root, `desktop-${core.version}.png`)
        const said = spawnSync(resolve(app), process.platform === "linux" ? ["--no-sandbox"] : ["--use-mock-keychain"], {
          env: {
            ...w.env,
            ...(process.env.DISPLAY && { DISPLAY: process.env.DISPLAY }),
            ...(process.env.XAUTHORITY && { XAUTHORITY: process.env.XAUTHORITY }),
            ROVE_DESKTOP_BIN: bin,
            ROVE_DESKTOP_USER_DATA: join(w.root, "ud"),
            ROVE_DESKTOP_SMOKE: shot,
          },
          encoding: "utf8",
          timeout: 180_000,
        })
        expect(`${said.stdout}${said.stderr}`).toContain("bridge up on http://127.0.0.1:")
        expect(existsSync(shot), "the page opened").toBe(true)
        expect(version(w, now)).toBe(FULL)
        expect(w.starts()).toEqual(["0.9.357", FULL])
        }
        expect(w.log("client.log"), "Desktop on an older Rove runs the daemon's").toContain(`running on Rove ${FULL}`)
      })
    })

async function inWorld(run: (w: World) => Promise<void>): Promise<void> {
  const w = new World()
  try {
    await run(w)
  } catch (err) {
    console.log(err)
    for (const log of ["daemon.log", "client.log"]) console.log(`--- ${log}\n${w.log(log).slice(-3000)}`)
    throw err
  } finally {
    await w.end()
  }
}

const failed: string[] = []
for (const [name, run] of matching(Object.entries(cases), values.only, ([name], asked) => name.includes(asked))) {
  const from = Date.now()
  try {
    await run()
    console.log(`ok   ${name} (${Math.round((Date.now() - from) / 1000)}s)`)
  } catch (err) {
    console.log(`FAIL ${name}\n${err instanceof Error ? err.stack : err}`)
    failed.push(name)
  }
}
if (!values.cores) rmSync(CORES, { recursive: true, force: true })
expect(failed).toEqual([])
process.exit(process.exitCode ?? 0)
