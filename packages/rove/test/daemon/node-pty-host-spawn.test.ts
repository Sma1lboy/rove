import { execFileSync, spawn as spawnChild } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import {
  type NodePtyHostResolution,
  bundleWithBun,
  resolveNodeBinary,
  resolveNodePtyHostSpawn,
} from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { describe, expect, test } from "vitest"

const DIR = "/pkg/src/client"
const PACKAGED = "/pkg/src/client/pty-host-node.mjs"
const ENTRY = "/pkg/src/daemon/pty/pty-host-node-entry.ts"
const CACHE = "/pkg/.cache/pty-host-node.mjs"
const PATH_DIR = "/tools/bin"
const NODE = "/tools/bin/node.EXE"
const ENV = { PATH: PATH_DIR, PATHEXT: ".EXE;.CMD" }

const norm = (path: string) => path.replace(/\\/g, "/").replace(/^[A-Za-z]:/, "")

const diskWith = (...present: string[]) => {
  const set = new Set(present)
  return (path: string) => set.has(norm(path))
}

const win = (over: NodePtyHostResolution = {}): NodePtyHostResolution => ({
  platform: "win32",
  moduleDir: DIR,
  env: ENV,
  exists: diskWith(NODE),
  bundle: async () => ({ success: true, logs: [] }),
  ...over,
})

describe("resolveNodePtyHostSpawn", () => {
  test("returns null off Windows so every other platform keeps the Bun host", async () => {
    expect(await resolveNodePtyHostSpawn({ platform: "darwin", moduleDir: DIR })).toBeNull()
    expect(await resolveNodePtyHostSpawn({ platform: "linux", moduleDir: DIR })).toBeNull()
  })

  test("prefers the bundle shipped next to the cli, without invoking a bundler", async () => {
    let bundled = false
    const spawn = await resolveNodePtyHostSpawn(
      win({
        exists: diskWith(NODE, PACKAGED, ENTRY),
        bundle: async () => {
          bundled = true
          return { success: true, logs: [] }
        },
      }),
    )
    expect(norm(spawn?.[0] ?? "")).toBe(NODE)
    expect(norm(spawn?.[1] ?? "")).toBe(PACKAGED)
    expect(bundled).toBe(false)
  })

  test("builds the dev entry into the daemon package's cache when no bundle shipped", async () => {
    const seen: Array<[string, string]> = []
    const spawn = await resolveNodePtyHostSpawn(
      win({
        exists: diskWith(NODE, ENTRY),
        bundle: async (entry, outFile) => {
          seen.push([norm(entry), norm(outFile)])
          return { success: true, logs: [] }
        },
      }),
    )
    expect(norm(spawn?.[1] ?? "")).toBe(CACHE)
    expect(seen).toEqual([[ENTRY, CACHE]])
  })

  test("surfaces bundler logs instead of returning a path to a file that was never written", async () => {
    await expect(
      resolveNodePtyHostSpawn(
        win({ exists: diskWith(NODE, ENTRY), bundle: async () => ({ success: false, logs: ["boom"] }) }),
      ),
    ).rejects.toThrow(/could not build the Windows PTY host — boom/)
  })

  test("says node is missing rather than letting the spawn fail into a 5s timeout", async () => {
    await expect(resolveNodePtyHostSpawn(win({ exists: diskWith(PACKAGED, ENTRY) }))).rejects.toThrow(
      /no node was found on PATH/,
    )
  })

  test("accepts a shim that only exists under a later PATHEXT entry", async () => {
    const shim = `${PATH_DIR}/node.CMD`
    const spawn = await resolveNodePtyHostSpawn(win({ exists: diskWith(shim, PACKAGED) }))
    expect(norm(spawn?.[0] ?? "")).toBe(shim)
  })

  test("resolves the real dev entry file on disk when moduleDir is not overridden", async () => {
    const seen: string[] = []
    const spawn = await resolveNodePtyHostSpawn({
      platform: "win32",
      env: ENV,
      exists: (path) => norm(path) === NODE || existsSync(path),
      bundle: async (entry) => {
        seen.push(entry)
        return { success: true, logs: [] }
      },
    })
    expect(spawn).not.toBeNull()
    expect(seen).toHaveLength(1)
    expect(existsSync(seen[0] ?? "")).toBe(true)
    expect(norm(seen[0] ?? "")).toMatch(/\/daemon\/pty\/pty-host-node-entry\.ts$/)
  })
})

describe("bundleWithBun", () => {
  const io = (buildOk: boolean) => {
    const calls: string[] = []
    return {
      calls,
      io: {
        build: async (config: { outdir: string; naming: string; external: string[]; target: string }) => {
          calls.push(`build:${norm(config.outdir)}/${config.naming}`)
          calls.push(`target:${config.target}`)
          calls.push(`external:${config.external.join(",")}`)
          return { success: buildOk, logs: buildOk ? [] : ["boom"] }
        },
        rename: async (from: string, to: string) => {
          calls.push(`rename:${norm(from)}->${norm(to)}`)
        },
        discard: async (path: string) => {
          calls.push(`discard:${norm(path)}`)
        },
      },
    }
  }

  test("builds to a pid-unique sibling and renames it into place", async () => {
    const { calls, io: fake } = io(true)
    const result = await bundleWithBun("/pkg/entry.ts", CACHE, fake)

    expect(result.success).toBe(true)
    const staging = `${CACHE}.${process.pid}.tmp`
    expect(calls).toContain(`build:/pkg/.cache/${staging.split("/").pop()}`)
    expect(calls).toContain(`rename:${staging}->${CACHE}`)
    expect(calls.some((c) => c.startsWith("discard:"))).toBe(false)
  })

  test("keeps the bundle node-targeted with node-pty external", async () => {
    const { calls, io: fake } = io(true)
    await bundleWithBun("/pkg/entry.ts", CACHE, fake)
    expect(calls).toContain("target:node")
    expect(calls).toContain("external:node-pty")
  })

  test("discards the partial and never renames when the build fails", async () => {
    const { calls, io: fake } = io(false)
    const result = await bundleWithBun("/pkg/entry.ts", CACHE, fake)

    expect(result.success).toBe(false)
    expect(calls).toContain(`discard:${CACHE}.${process.pid}.tmp`)
    expect(calls.some((c) => c.startsWith("rename:"))).toBe(false)
  })
})

describe("resolveNodeBinary", () => {
  test("returns null when PATH is empty or unset rather than a bare name", () => {
    expect(resolveNodeBinary({}, diskWith(NODE), "win32")).toBeNull()
    expect(resolveNodeBinary({ PATH: "" }, diskWith(NODE), "win32")).toBeNull()
  })

  test("reads Path when PATH is absent — Windows env casing is not guaranteed", () => {
    expect(norm(resolveNodeBinary({ Path: PATH_DIR, PATHEXT: ".EXE" }, diskWith(NODE), "win32") ?? "")).toBe(NODE)
  })

  test("POSIX looks for a bare node, with no extension appended", () => {
    const posixNode = "/usr/local/bin/node"
    expect(norm(resolveNodeBinary({ PATH: "/usr/local/bin" }, diskWith(posixNode), "linux") ?? "")).toBe(posixNode)
    expect(resolveNodeBinary({ PATH: "/usr/local/bin" }, diskWith("/usr/local/bin/node.EXE"), "linux")).toBeNull()
  })

  test("scans PATH in order and takes the first directory that has one", () => {
    const first = "/a/node.EXE"
    const second = "/b/node.EXE"
    const env = { PATH: ["/a", "/b"].join(delimiter), PATHEXT: ".EXE" }
    expect(norm(resolveNodeBinary(env, diskWith(first, second), "win32") ?? "")).toBe(first)
    expect(norm(resolveNodeBinary(env, diskWith(second), "win32") ?? "")).toBe(second)
  })
})

describe("defaultPtyHostSocketPath", () => {
  test("Windows gets a named pipe, since node cannot bind a filesystem socket there", () => {
    expect(defaultPtyHostSocketPath("C:\\Users\\dev", "win32")).toMatch(/^\\\\\.\\pipe\\rove-[0-9a-f]{8}-pty$/)
  })
})

const DAEMON_PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../rove-daemon")

describe("Node PTY host boot", () => {
  test("answers hello immediately while prepareSpawn is pending, and gates pty.open until ready", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pty-prep-"))
    const socketPath =
      process.platform === "win32"
        ? `\\\\.\\pipe\\rove-test-prep-${process.pid}-${Date.now()}`
        : join(process.platform === "darwin" ? "/tmp" : tmpdir(), `rove-pty-prep-${process.pid}-${Date.now()}.sock`)
    const pidPath = join(dir, "pty.pid")
    const gate = Promise.withResolvers<void>()
    let spawned = 0
    const server = await startPtyHostServer({
      socketPath,
      pidPath,
      freezeDir: join(dir, "pty-sessions"),
      prepareSpawn: () => gate.promise,
      driver: () => {
        spawned += 1
        const exit = Promise.withResolvers<{ code: number | null; signal: string | null }>()
        return {
          pid: -4242,
          exited: exit.promise,
          write: () => {},
          resize: () => {},
          close: () => exit.resolve({ code: 0, signal: null }),
          kill: () => exit.resolve({ code: 0, signal: null }),
        }
      },
    })
    const client = new RoveDaemonClient(socketPath)
    try {
      await client.connect()
      const hello = await client.request<{ ptyHost: boolean }>("hello", { protocolVersion: 2 })
      expect(hello.ptyHost).toBe(true)

      let openResolved = false
      const openPromise = client.request("pty.open", { key: "t1::tab-1", cwd: dir, command: ["sh"] }).then((res) => {
        openResolved = true
        return res
      })
      await client.request("pty.list")
      expect(openResolved).toBe(false)
      expect(spawned).toBe(0)

      gate.resolve()
      await openPromise
      expect(openResolved).toBe(true)
      expect(spawned).toBe(1)
    } finally {
      client.close()
      await server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("bundles pty-host-node-entry.ts and boots cleanly under Node to answer hello", async () => {
    const cacheDir = join(DAEMON_PKG_ROOT, ".cache")
    mkdirSync(cacheDir, { recursive: true })
    const entry = join(DAEMON_PKG_ROOT, "src/daemon/pty/pty-host-node-entry.ts")
    const bundlePath = join(cacheDir, `pty-host-node-test-${process.pid}-${Date.now()}.mjs`)
    const homeDir = mkdtempSync(join(tmpdir(), "rove-node-pty-boot-"))
    const socketPath =
      process.platform === "win32"
        ? `\\\\.\\pipe\\rove-test-node-pty-${process.pid}-${Date.now()}`
        : join(process.platform === "darwin" ? "/tmp" : tmpdir(), `rove-node-pty-${process.pid}-${Date.now()}.sock`)
    const pidPath = join(homeDir, "pty.pid")
    let child: ReturnType<typeof spawnChild> | null = null
    let output = ""
    try {
      execFileSync(
        "bun",
        ["build", entry, "--target=node", "--format=esm", "--external=node-pty", `--outfile=${bundlePath}`],
        { cwd: DAEMON_PKG_ROOT, encoding: "utf8" },
      )
      const nodeBin = resolveNodeBinary()
      expect(nodeBin).not.toBeNull()
      child = spawnChild(nodeBin as string, [bundlePath], {
        env: {
          ...process.env,
          ROVE_HOME_DIR: homeDir,
          ROVE_PTY_SOCKET_PATH: socketPath,
          ROVE_PTY_PID_PATH: pidPath,
        },
        stdio: ["ignore", "pipe", "pipe"],
      })
      child.stdout?.on("data", (chunk) => {
        output += String(chunk)
      })
      child.stderr?.on("data", (chunk) => {
        output += String(chunk)
      })
      const exited = new Promise<number | null>((resolveExit) => {
        child?.once("exit", (code) => resolveExit(code))
      })
      const deadline = Date.now() + 10_000
      let hello: { ptyHost: boolean; pid: number } | null = null
      while (Date.now() < deadline) {
        if (child.exitCode !== null) {
          throw new Error(`node pty host exited early (${child.exitCode}):\n${output}`)
        }
        const client = new RoveDaemonClient(socketPath)
        try {
          await client.connect()
          hello = await client.request<{ ptyHost: boolean; pid: number }>("hello", { protocolVersion: 2 })
          await client.request("daemon.stop", { force: true })
          client.close()
          break
        } catch {
          client.close()
          await new Promise((r) => setTimeout(r, 50))
        }
      }
      expect(hello, `node pty host did not answer hello:\n${output}`).toMatchObject({
        ptyHost: true,
        pid: child.pid,
      })
      expect(await exited).toBe(0)
    } finally {
      if (child && child.exitCode === null) child.kill()
      rmSync(bundlePath, { force: true })
      rmSync(homeDir, { recursive: true, force: true })
    }
  }, 20_000)
})
