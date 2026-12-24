import { type ChildProcess, execFile, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { homedir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { isExecutable, wrapSpawnWithDisclaim } from "./disclaim"

const PREFERRED_PORT_BASE = 47_000
const PREFERRED_PORT_SPAN = 2_000

export function preferredPortFor(profileKey: string): number {
  const hash = createHash("sha256").update(profileKey).digest()
  return PREFERRED_PORT_BASE + (hash.readUInt16BE(0) % PREFERRED_PORT_SPAN)
}

const WINDOWS = process.platform === "win32"

const NAMES = WINDOWS ? ["rove.exe", "rove.cmd"] : ["rove"]

const KNOWN_DIRS = WINDOWS
  ? [join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "npm"), join(homedir(), ".bun", "bin")]
  : [
      "/opt/homebrew/bin",
      "/usr/local/bin",
      join(homedir(), ".bun", "bin"),
      join(homedir(), ".local", "bin"),
      join(homedir(), ".npm-global", "bin"),
      join(homedir(), ".volta", "bin"),
      join(homedir(), ".asdf", "shims"),
    ]

function versionManagerDirs(): string[] {
  const out: string[] = []
  const nvm = join(homedir(), ".nvm", "versions", "node")
  try {
    for (const version of readdirSync(nvm)) out.push(join(nvm, version, "bin"))
  } catch {}
  return out
}

export interface Started {
  readonly url: string
  readonly origin: string
  readonly pid?: number
  stop(): void
  onExit(fn: () => void): void
}

function searchDirs(): string[] {
  return [
    ...new Set([...(process.env.PATH ?? "").split(delimiter).filter(Boolean), ...KNOWN_DIRS, ...versionManagerDirs()]),
  ]
}

export async function findRove(savedPathFile: string): Promise<string | null> {
  const saved = readIfAny(savedPathFile)?.trim()
  if (saved && isExecutable(saved)) return saved
  const fromEnv = process.env.ROVE_DESKTOP_BIN?.trim()
  if (fromEnv && isExecutable(fromEnv)) return fromEnv
  let found: string | null = null
  for (const dir of searchDirs()) {
    for (const name of NAMES) {
      const candidate = join(dir, name)
      if (isExecutable(candidate)) {
        found = candidate
        break
      }
    }
    if (found) break
  }
  found ??= WINDOWS ? null : await fromLoginShell()
  if (found) {
    try {
      rememberRove(savedPathFile, found)
    } catch {}
  }
  return found
}

function fromLoginShell(): Promise<string | null> {
  const shell = process.env.SHELL || "/bin/zsh"
  const wrapped = wrapSpawnWithDisclaim(shell, ["-lc", "command -v rove"])
  return new Promise((resolve) => {
    execFile(wrapped.command, wrapped.args, { encoding: "utf8", timeout: 5_000 }, (_err, stdout) => {
      const path = (stdout ?? "").trim().split("\n").pop()?.trim()
      resolve(path && isExecutable(path) ? path : null)
    })
  })
}

function launch(bin: string, args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  const stdio: ["pipe", "pipe", "pipe"] = ["pipe", "pipe", "pipe"]
  if (WINDOWS && /\.(cmd|bat)$/i.test(bin)) return spawn(`"${bin}"`, args, { stdio, env, shell: true })
  const wrapped = wrapSpawnWithDisclaim(bin, args, { env })
  return spawn(wrapped.command, wrapped.args, { stdio, env, detached: !WINDOWS })
}

export function rememberRove(savedPathFile: string, path: string): void {
  writeFileSync(savedPathFile, `${path}\n`, "utf8")
}

function readIfAny(path: string): string | null {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

function freePort(): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>()
  const server = createServer()
  server.once("error", reject)
  server.listen(0, "127.0.0.1", () => {
    const address = server.address()
    const port = typeof address === "object" && address ? address.port : 0
    server.close(() => (port ? resolve(port) : reject(new Error("no free port"))))
  })
  return promise
}

function tryBindPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    server.once("error", () => resolve(false))
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true))
    })
  })
}

async function pickPort(preferredPort?: number): Promise<number> {
  if (preferredPort && preferredPort >= 1024 && preferredPort <= 65535 && (await tryBindPort(preferredPort))) {
    return preferredPort
  }
  return freePort()
}

const OPEN_LINE = /^open: (http:\/\/\S+)$/

export function redact(text: string): string {
  return text.replace(/token=[^\s&"']+/g, "token=…")
}

export async function start(opts: {
  bin: string
  attempts?: number
  port?: number
  preferredPort?: number
}): Promise<Started> {
  const fixed = process.env.ROVE_DESKTOP_URL?.trim()
  if (fixed) return { url: fixed, origin: new URL(fixed).origin, stop: () => {}, onExit: () => {} }

  let lastError = ""
  for (let attempt = 0; attempt < (opts.attempts ?? 3); attempt++) {
    const port = opts.port ?? (attempt === 0 ? await pickPort(opts.preferredPort) : await freePort())
    const child = launch(opts.bin, ["--web", "--no-qr", "--port", String(port)], {
      ...process.env,
      PATH: [dirname(opts.bin), ...searchDirs()].join(delimiter),
      FORCE_COLOR: "0",
      NO_COLOR: "1",
      ROVE_WEB_STDIN_LEASE: String(port),
    })
    const onAppExit = () => stop(child)
    process.once("exit", onAppExit)
    child.once("close", () => process.off("exit", onAppExit))
    try {
      const url = await openLine(child, port)
      return {
        url,
        origin: new URL(url).origin,
        pid: child.pid,
        stop: () => stop(child),
        onExit: (fn) => {
          if (child.exitCode !== null || child.signalCode !== null) fn()
          else child.once("exit", () => fn())
        },
      }
    } catch (err) {
      stop(child)
      lastError = err instanceof Error ? err.message : String(err)
      if (!/in use/i.test(lastError)) break
    }
  }
  throw new Error(lastError || "the bridge did not start")
}

function openLine(child: ChildProcess, port: number): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  let settled = false
  let buffer = ""
  let stderr = ""
  const onStdout = (chunk: string) => {
    buffer += chunk
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      const url = OPEN_LINE.exec(line.trim())?.[1]
      if (url) done(() => resolve(url))
    }
  }
  const onStderr = (chunk: string) => {
    stderr = `${stderr}${chunk}`.slice(-4000)
  }
  const onError = (err: Error) => done(() => reject(new Error(`could not run ${child.spawnfile}: ${err.message}`)))
  const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
    const tail = redact(stderr).trim().split("\n").slice(-6).join("\n")
    done(() => reject(new Error(tail || `rove --web exited (${signal ?? `code ${code}`})`)))
  }
  const done = (fn: () => void) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    child.stdout?.removeListener("data", onStdout)
    child.stderr?.removeListener("data", onStderr)
    child.removeListener("error", onError)
    child.removeListener("exit", onExit)
    child.stdout?.resume()
    child.stderr?.resume()
    fn()
  }
  const timer = setTimeout(
    () => done(() => reject(new Error(`no page from rove --web after 45s (port ${port})`))),
    45_000,
  )
  child.stdout?.setEncoding("utf8")
  child.stdout?.on("data", onStdout)
  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", onStderr)
  child.once("error", onError)
  child.once("exit", onExit)
  return promise
}

function stop(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (WINDOWS) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" })
    return
  }
  signalGroup(child.pid, "SIGTERM")
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) signalGroup(child.pid, "SIGKILL")
  }, 3_000).unref()
}

function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return
  try {
    process.kill(-pid, signal)
  } catch {}
}
