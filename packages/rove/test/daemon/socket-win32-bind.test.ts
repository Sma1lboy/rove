import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { type Server, type Socket, connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { listenOnUnixSocket } from "@sma1lboy/rove-daemon/daemon/runtime/socket-guard.ts"
import { afterEach, describe, expect, it, vi } from "vitest"

const net = vi.hoisted(() => ({ connectFailsWithEnoent: false }))

vi.mock("node:net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:net")>()
  const connect = (path: string) => actual.connect(net.connectFailsWithEnoent ? `${path}.missing` : path)
  return { ...actual, connect, default: { ...actual, connect } }
})

const dirs: string[] = []
const rawServers: Server[] = []
const openSockets = new Set<Socket>()
const children: ChildProcess[] = []
const packageRoot = fileURLToPath(new URL("../../", import.meta.url))

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

function makeReplyServer(reply: string): Server {
  const server = createServer((socket) => {
    openSockets.add(socket)
    socket.on("close", () => openSockets.delete(socket))
    socket.on("error", () => {})
    socket.end(reply)
  })
  rawServers.push(server)
  return server
}

function readSocketReply(socketPath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = connect(socketPath)
    let data = ""
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8")
    })
    socket.once("end", () => resolve(data))
    socket.once("error", (err) => {
      socket.destroy()
      reject(err)
    })
  })
}

function closeRawServer(server: Server): Promise<void> {
  return new Promise<void>((resolve) => {
    try {
      server.close(() => resolve())
    } catch {
      resolve()
    }
  })
}

function makeFakeServer(): { readonly server: Server; readonly listened: string[]; closed: () => number } {
  const listened: string[] = []
  let closedCount = 0
  const server = {
    once: () => server,
    removeListener: () => server,
    listen: (path: string, cb: () => void) => {
      listened.push(path)
      cb()
    },
    close: (cb: () => void) => {
      closedCount += 1
      cb()
    },
    unref: () => {},
  } as unknown as Server
  return { server, listened, closed: () => closedCount }
}

async function withPlatform<T>(platform: NodeJS.Platform, fn: () => Promise<T>): Promise<T> {
  const realPlatform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor
  Object.defineProperty(process, "platform", { ...realPlatform, value: platform })
  try {
    return await fn()
  } finally {
    Object.defineProperty(process, "platform", realPlatform)
  }
}

function launchBunListener(label: string, socketPath: string): { child: ChildProcess; verdict: Promise<string> } {
  const script = [
    'import { createServer } from "node:net"',
    'import { listenOnUnixSocket } from "@sma1lboy/rove-daemon/daemon/runtime/socket-guard.ts"',
    "const label = process.argv[1]",
    "const socketPath = process.argv[2]",
    'const server = createServer((s) => s.once("data", () => s.end(label)))',
    "try {",
    "  await listenOnUnixSocket(server, socketPath)",
    '  console.log("won:" + label)',
    "  await new Promise(() => {})",
    "} catch (err) {",
    '  console.log("lost:" + (err?.code ?? "ERR"))',
    "  process.exit(0)",
    "}",
  ].join("\n")
  const child = spawn(process.env.ROVE_TEST_BUN ?? "bun", ["-e", script, label, socketPath], {
    cwd: packageRoot,
    stdio: ["ignore", "pipe", "pipe"],
  })
  children.push(child)
  const verdict = new Promise<string>((resolve, reject) => {
    let out = ""
    let err = ""
    child.stdout?.on("data", (chunk) => {
      out += chunk.toString("utf8")
      if (out.includes("\n")) resolve(out.trim())
    })
    child.stderr?.on("data", (chunk) => {
      err += chunk.toString("utf8")
    })
    child.once("error", reject)
    child.once("exit", () => {
      if (!out.includes("\n")) reject(new Error(`child ${label} exited early: ${out}${err}`))
    })
  })
  return { child, verdict }
}

function readBunSocketReply(socketPath: string, request = "who\n"): Promise<string> {
  const script = [
    'import { connect } from "node:net"',
    "const socket = connect(process.argv[1])",
    "socket.write(process.argv[2])",
    'let data = ""',
    'socket.on("data", (chunk) => { data += chunk.toString("utf8") })',
    'socket.once("end", () => { process.stdout.write(data); process.exit(0) })',
    'socket.once("error", (err) => { console.error(err.message); process.exit(1) })',
  ].join("\n")
  const child = spawn(process.env.ROVE_TEST_BUN ?? "bun", ["-e", script, socketPath, request], {
    cwd: packageRoot,
    stdio: ["ignore", "pipe", "pipe"],
  })
  children.push(child)
  return new Promise<string>((resolve, reject) => {
    let out = ""
    let err = ""
    child.stdout?.on("data", (chunk) => {
      out += chunk.toString("utf8")
    })
    child.stderr?.on("data", (chunk) => {
      err += chunk.toString("utf8")
    })
    child.once("error", reject)
    child.once("exit", (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(`bun reply probe exited ${code}: ${err}`))
    })
  })
}

afterEach(async () => {
  net.connectFailsWithEnoent = false
  await Promise.all(
    children.splice(0).map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exited = once(child, "exit")
      child.kill("SIGKILL")
      await exited
    }),
  )
  for (const socket of openSockets) socket.destroy()
  openSockets.clear()
  for (const server of rawServers.splice(0)) await closeRawServer(server)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("windows AF_UNIX direct bind", () => {
  it.skipIf(process.platform === "win32")(
    "listens directly at a filesystem socket path on win32 without temp staging or stat",
    async () => {
      const dir = makeTempDir("rove-win-sock-")
      const socketPath = join(dir, "daemon.sock")
      const fake = makeFakeServer()

      await withPlatform("win32", () => listenOnUnixSocket(fake.server, socketPath))

      expect(fake.listened).toEqual([socketPath])
      expect(fake.closed()).toBe(0)
      expect(readdirSync(dir)).toEqual([])
    },
  )

  it.skipIf(process.platform === "win32")(
    "unlinks a stale socket and rejects a live listener on win32 without temp staging or stat",
    async () => {
      const dir = makeTempDir("rove-win-stale-")
      const socketPath = join(dir, "daemon.sock")

      writeFileSync(socketPath, "")
      const fake = makeFakeServer()
      await withPlatform("win32", () => listenOnUnixSocket(fake.server, socketPath))

      expect(fake.listened).toEqual([socketPath])
      expect(fake.closed()).toBe(0)
      expect(existsSync(socketPath)).toBe(false)
      expect(readdirSync(dir)).toEqual([])

      const dead = makeReplyServer("dead")
      await listenOnUnixSocket(dead, socketPath)
      await closeRawServer(dead)
      expect(readdirSync(dir)).toEqual(["daemon.sock"])

      const rebound = makeReplyServer("win-rebound")
      const challenger = makeReplyServer("win-challenger")
      await withPlatform("win32", async () => {
        await listenOnUnixSocket(rebound, socketPath)
        await expect(listenOnUnixSocket(challenger, socketPath)).rejects.toMatchObject({ code: "EADDRINUSE" })
      })

      expect(await readSocketReply(socketPath)).toBe("win-rebound")
      expect(readdirSync(dir)).toEqual(["daemon.sock"])
    },
  )

  it.skipIf(process.platform === "win32")(
    "replaces a leftover socket file when Bun reports the failed connect as ENOENT, and says so when it cannot",
    async () => {
      const dir = makeTempDir("rove-win-enoent-")
      const socketPath = join(dir, "daemon.sock")
      net.connectFailsWithEnoent = true

      writeFileSync(socketPath, "")
      const fake = makeFakeServer()
      await withPlatform("win32", () => listenOnUnixSocket(fake.server, socketPath))
      expect(fake.listened).toEqual([socketPath])
      expect(existsSync(socketPath)).toBe(false)

      mkdirSync(socketPath)
      const blocked = makeFakeServer()
      await withPlatform("win32", () =>
        expect(listenOnUnixSocket(blocked.server, socketPath)).rejects.toThrow(
          `could not remove the leftover socket file ${socketPath}`,
        ),
      )
      expect(blocked.listened).toEqual([])
    },
  )

  it.runIf(process.platform === "win32")(
    "binds a real AF_UNIX socket file under Bun, replaces a stale socket after SIGKILL, and rejects a live listener on Windows",
    async () => {
      const dir = makeTempDir("rove-win-afunix-")
      const socketPath = join(dir, "daemon.sock")

      const first = launchBunListener("win-first", socketPath)
      expect(await first.verdict).toBe("won:win-first")
      expect(await readBunSocketReply(socketPath)).toBe("win-first")
      expect(readdirSync(dir)).toEqual(["daemon.sock"])

      expect(await launchBunListener("win-challenger", socketPath).verdict).toBe("lost:EADDRINUSE")
      expect(await readBunSocketReply(socketPath)).toBe("win-first")

      const exited = once(first.child, "exit")
      first.child.kill("SIGKILL")
      await exited
      expect(readdirSync(dir)).toEqual(["daemon.sock"])

      const second = launchBunListener("win-second", socketPath)
      expect(await second.verdict).toBe("won:win-second")
      expect(await readBunSocketReply(socketPath)).toBe("win-second")
      expect(readdirSync(dir)).toEqual(["daemon.sock"])
    },
    15_000,
  )
})
