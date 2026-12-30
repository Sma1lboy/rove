import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { BUN_DIR, type Core, SYSTEM_PATH } from "./cores.ts"

const WINDOWS = process.platform === "win32"

export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function until<T>(what: string, look: () => T | null | undefined | false, ms = 45_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) {
    const got = look()
    if (got) return got
  }
  throw new Error(`never: ${what}`)
}

const freePort = () => {
  const { promise, resolve } = Promise.withResolvers<number>()
  const server = createServer().listen(0, "127.0.0.1", () => {
    const at = server.address()
    server.close(() => resolve(typeof at === "object" && at ? at.port : 0))
  })
  return promise
}

export interface Window {
  readonly child: ChildProcess
  readonly url: string
  said(): string
  close(): Promise<void>
}

export class World {
  readonly root = mkdtempSync(join(realpathSync.native(WINDOWS ? tmpdir() : "/tmp"), "rv-"))
  readonly home: string
  readonly state: string
  readonly project = join(this.root, "project")
  readonly env: Record<string, string>
  private readonly windows = new Set<Window>()

  constructor(extra: Record<string, string> = {}, home?: string) {
    this.home = home ?? join(this.root, "home")
    this.state = join(this.home, ".rove")
    for (const dir of [this.home, this.project]) mkdirSync(dir, { recursive: true })
    this.env = {
      ...(WINDOWS ? (process.env as Record<string, string>) : {}),
      HOME: this.home,
      USERPROFILE: this.home,
      TMPDIR: this.root,
      LANG: "en_US.UTF-8",
      PATH: [BUN_DIR, SYSTEM_PATH].join(delimiter),
      ROVE_NO_BUN_BOOTSTRAP: "1",
      ...extra,
    }
    const git = (...args: string[]) => execFileSync("git", args, { cwd: this.project, env: this.env, stdio: "ignore" })
    git("init", "-q")
    git("-c", "user.name=walk", "-c", "user.email=walk@test.local", "commit", "-q", "--allow-empty", "-m", "start")
    if (WINDOWS) for (const key of Object.keys(this.env)) if (key.startsWith("ROVE_") && !(key in extra)) delete this.env[key]
  }

  cli(core: Core, args: readonly string[], env: Record<string, string> = {}): string {
    const [command = "", ...rest] = core.argv
    try {
      return execFileSync(command, [...rest, ...args], {
        env: { ...this.env, ...env },
        cwd: this.project,
        encoding: "utf8",
        timeout: 120_000,
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (err) {
      const { stdout, stderr } = err as { stdout?: string; stderr?: string }
      return `${stdout ?? ""}${stderr ?? ""}`
    }
  }

  async open(core: Core, env: Record<string, string> = {}): Promise<Window> {
    return this.openOnce(core, env).catch((err: Error) => {
      if (!WINDOWS || !err.message.includes("daemon did not start")) throw err
      console.log(`${core.version} took longer than its 20 s to start on this cold machine; opening it again`)
      return this.openOnce(core, env)
    })
  }

  private async openOnce(core: Core, env: Record<string, string>): Promise<Window> {
    const port = await freePort()
    const [command = "", ...rest] = core.argv
    const child = spawn(command, [...rest, "--web", "--no-qr", "--port", String(port)], {
      env: { ...this.env, ...env },
      cwd: this.project,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let said = ""
    child.stdout?.on("data", (part) => (said += String(part)))
    child.stderr?.on("data", (part) => (said += String(part)))
    const url = await until(`${core.version} --web to open`, () => {
      if (child.exitCode !== null) throw new Error(`${core.version} --web ended: ${said}`)
      return /open: (http:\/\/\S+)/.exec(said)?.[1]
    }, 90_000)
    const window: Window = {
      child,
      url,
      said: () => said,
      close: async () => {
        this.windows.delete(window)
        if (child.pid && WINDOWS) execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" })
        else child.kill("SIGTERM")
        await until("the window to close", () => child.exitCode !== null || child.signalCode !== null)
      },
    }
    this.windows.add(window)
    return window
  }

  serve(core: Core, env: Record<string, string> = {}): void {
    const [command = "", ...rest] = core.argv
    spawn(command, [...rest, "daemon", "start", "--resident"], { env: { ...this.env, ...env }, cwd: this.project, stdio: "ignore", detached: true }).unref()
  }

  pid(name: "daemon" | "pty"): number | null {
    try {
      const pid = Number.parseInt(readFileSync(join(this.state, `${name}.pid`), "utf8"), 10)
      return pid > 0 && alive(pid) ? pid : null
    } catch {
      return null
    }
  }

  daemon(core: Core): { version: string; pid: number; socketPath: string; invocation?: string[] } | null {
    try {
      const { roveVersion, daemonPid, socketPath, invocation } = JSON.parse(this.cli(core, ["daemon", "status", "--json"]))
      return roveVersion ? { version: roveVersion, pid: daemonPid, socketPath, invocation } : null
    } catch {
      return null
    }
  }

  session(core: Core, name = "one"): Promise<number> {
    const file = join(this.root, `${name}.pid`)
    const engine = join(this.root, `${name}.sh`)
    writeFileSync(engine, `#!/bin/sh\n${WINDOWS ? "cat /proc/$$/winpid" : "echo $$"} > "${file.replaceAll("\\", "/")}"\nwhile :; do date > "${file.replaceAll("\\", "/")}.beat"; sleep 1; done\n`)
    const added = this.cli(core, ["api", "add", "--repo", this.project, "--command", `sh ${engine.replaceAll("\\", "/")}`, "--start=true"])
    return until(`the session's process: ${added.slice(0, 600)}\n${this.log("pty.log").slice(-600)}`, () => existsSync(`${file}.beat`) && Number.parseInt(readFileSync(file, "utf8"), 10))
  }

  beat(name = "one"): string {
    return readFileSync(join(this.root, `${name}.pid.beat`), "utf8")
  }

  log(name = "daemon.log"): string {
    const file = join(this.state, name)
    return existsSync(file) ? readFileSync(file, "utf8") : ""
  }

  starts(): string[] {
    return [...this.log().matchAll(/daemon starting — (\S+) \(pid \d+, v([^)]+)\)/g)].map((m) => m[2] ?? "")
  }

  async end(): Promise<void> {
    for (const window of [...this.windows]) await window.close().catch(() => {})
    const pty = this.pid("pty")
    if (WINDOWS) {
      for (const pid of [pty, this.pid("daemon")]) if (pid) spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"])
      await Bun.sleep(1_000)
      try {
        rmSync(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      } catch (err) {
        console.log(`left on this machine: ${err}`)
      }
      return
    }
    const kids = pty ? execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).split("\n").flatMap((row) => {
      const [pid, parent] = row.trim().split(/\s+/).map(Number)
      return parent === pty && pid ? [pid] : []
    }) : []
    for (const signal of ["SIGTERM", "SIGKILL"] as const)
      for (const pid of [this.pid("daemon"), pty, ...kids]) {
        if (!pid || !alive(pid)) continue
        try {
          process.kill(pid, signal)
        } catch {}
        for (let i = 0; i < 40 && alive(pid); i++) await Bun.sleep(100)
      }
    rmSync(this.root, { recursive: true, force: true, maxRetries: 5 })
  }
}
