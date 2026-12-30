import { randomBytes } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { connect, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { lanIps } from "@sma1lboy/rove-core/machines/ports/lan-lookup.ts"
import { relayPortFailure } from "@sma1lboy/rove-core/machines/ports/port-forward.ts"
import { startMachineRelayHost } from "@sma1lboy/rove-core/machines/relay/host.ts"
import { RelayLink } from "@sma1lboy/rove-core/machines/relay/link.ts"
import { newPairingId, removeHostPairing, saveHostPairing } from "@sma1lboy/rove-core/machines/relay/store.ts"
import { type ExecRequest, PORT_REFUSED, type PortRequest } from "@sma1lboy/rove-core/machines/relay/wire.ts"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { parseExecArgs } from "../../src/cli/machine/machine-exec.ts"
import { relayGate } from "../../src/machines/relay-gate.ts"
import { startRelay } from "./relay-fixture.ts"

const secret = "s".repeat(43)
const id = newPairingId()
let relay: { url: string; close(): void }
let host: { stop(): void }
let home = ""
let work = ""
let denied: string[] = []

beforeAll(async () => {
  relay = await startRelay()
  const registered = Promise.withResolvers<void>()
  home = mkdtempSync(join(tmpdir(), "rx-"))
  work = realpathSync(mkdtempSync(join(tmpdir(), "rx-work-")))
  saveHostPairing(id, { secret, server: relay.url, peerName: "laptop", createdAt: "" }, home)
  host = startMachineRelayHost({
    daemonSocket: join(home, "d.sock"),
    ptySocket: join(home, "p.sock"),
    authorize: relayGate(() => denied),
    home,
    log: (line) => line.includes("waiting on the relay") && registered.resolve(),
  })
  await registered.promise
})

afterAll(() => {
  host.stop()
  relay.close()
  for (const dir of [home, work]) rmSync(dir, { recursive: true, force: true })
})

interface Ran {
  readonly code: number
  readonly why?: string
  readonly out: Buffer
  readonly err: string
}

function start(req: ExecRequest, stdin?: Buffer) {
  const link = new RelayLink(relay.url, secret)
  const out: Buffer[] = []
  const err: Buffer[] = []
  const done = Promise.withResolvers<Ran>()
  const control = link.exec(req, {
    data: (chunk, stderr) => void (stderr ? err : out).push(chunk),
    exit: (code, why) => {
      link.close()
      done.resolve({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString(), ...(why ? { why } : {}) })
    },
  })
  void control.then((running) => {
    if (stdin) running.write(stdin)
    running.end()
  })
  return { done: done.promise, control, text: () => Buffer.concat(out).toString() }
}

const run = (req: ExecRequest, stdin?: Buffer): Promise<Ran> => start(req, stdin).done

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("commands through a relay pairing", () => {
  it("runs in the directory asked for and keeps stdout, stderr and the exit code apart", async () => {
    const ran = await run({ cmd: "pwd; echo oops >&2; exit 3", cwd: work })
    expect({ ...ran, out: ran.out.toString() }).toEqual({ code: 3, out: `${work}\n`, err: "oops\n" })
    const missing = await run({ cmd: "true", cwd: join(work, "nope") })
    expect(missing).toMatchObject({ code: 255, why: expect.stringContaining("no directory") })
    expect(await run({ cmd: "true", cwd: `${work}\0x` })).toMatchObject({ code: 255 })
    expect((await run({ cmd: "echo still-up", cwd: work })).out.toString()).toBe("still-up\n")
  }, 20_000)

  it("carries a file there and back byte for byte through stdin and stdout", async () => {
    const bytes = randomBytes(300_000)
    expect((await run({ cmd: "cat > blob.bin", cwd: work }, bytes)).code).toBe(0)
    expect(readFileSync(join(work, "blob.bin")).equals(bytes)).toBe(true)
    const back = await run({ cmd: "cat blob.bin", cwd: work })
    expect(back.out.equals(bytes)).toBe(true)
  }, 20_000)

  it("refuses a command while the host denies terminals, without running it", async () => {
    denied = ["terminals"]
    const ran = await run({ cmd: "touch ran-anyway", cwd: work })
    denied = []
    expect(ran).toMatchObject({ code: 255, why: expect.stringContaining("terminals") })
    expect(existsSync(join(work, "ran-anyway"))).toBe(false)
  }, 20_000)

  it("carries a port of this computer's loopback, says why one failed, and refuses it with terminals denied", async () => {
    const bytes = randomBytes(300_000)
    const site = createServer((conn) => conn.on("error", () => {}).pipe(conn))
    await new Promise<void>((ready) => site.listen(0, "127.0.0.1", ready))
    const { port } = site.address() as { port: number }
    const path = join(home, "way.sock")
    const ends: (string | null)[] = []
    const link = new RelayLink(relay.url, secret)
    let to: PortRequest = { port, address: "127.0.0.1" }
    const through = createServer((conn) => {
      const over = (why: string | null) => void ends.push(why)
      void link.attach("port", conn, to, over, () => {})
    })
    await new Promise<void>((ready) => through.listen(path, ready))
    const ask = () =>
      new Promise<Buffer>((resolve) => {
        const got: Buffer[] = []
        const conn = connect(path, () => conn.write(bytes))
        conn.on("data", (chunk) => {
          got.push(Buffer.from(chunk))
          if (Buffer.concat(got).length >= bytes.length) conn.end()
        })
        conn.on("error", () => {})
        conn.on("close", () => resolve(Buffer.concat(got)))
      })
    expect((await ask()).equals(bytes)).toBe(true)
    denied = ["terminals"]
    expect((await ask()).length).toBe(0)
    denied = []
    expect(relayPortFailure(ends.at(-1) ?? null)).toBe("barred")
    for (const address of ["169.254.169.254", "8.8.8.8", "0.0.0.0", "example.com", "::ffff:10.0.0.1"]) {
      to = { port, address }
      expect((await ask()).length, address).toBe(0)
      expect(ends.at(-1), address).toBe(PORT_REFUSED)
    }
    to = { port, address: `rove-test-${process.pid}.local` }
    await lanIps(to.address, async () => ["127.0.0.1"])
    expect((await ask()).equals(bytes)).toBe(true)
    site.close()
    to = { port, address: "127.0.0.1" }
    expect((await ask()).length).toBe(0)
    expect(relayPortFailure(ends.at(-1) ?? null)).toBe("closed")
    expect(relayPortFailure("unknown stream")).toBe("old")
    link.close()
    through.close()
  }, 20_000)

  it("lets a paired computer open a plain folder here, under the same create switch as a worktree", () => {
    const ask = (name: string, off: string[]) => relayGate(() => off)({ stream: "daemon", name, payload: {} })
    expect(ask("task.openDir", [])).toBeNull()
    expect(ask("task.worktreeOnly", [])).toBeNull()
    expect(ask("task.openDir", ["create"])).toMatchObject({ cls: "create" })
    expect(ask("task.worktreeOnly", ["edit"])).toMatchObject({ cls: "edit" })
  })

  it("ends the command and what it started on a timeout, an interrupt and a revoke", async () => {
    const sleeper = "sleep 300 & echo $!; wait"
    const timed = await run({ cmd: sleeper, timeoutMs: 500 })
    expect(timed).toMatchObject({ code: 124, why: expect.stringContaining("timed out") })
    await expect.poll(() => alive(Number(timed.out.toString()))).toBe(false)

    const stopped = start({ cmd: sleeper })
    await expect.poll(() => stopped.text()).toMatch(/\d+\n/)
    ;(await stopped.control).kill()
    await expect.poll(() => alive(Number(stopped.text()))).toBe(false)

    const cut = start({ cmd: sleeper })
    await expect.poll(() => cut.text()).toMatch(/\d+\n/)
    removeHostPairing(id, home)
    expect(await cut.done).toMatchObject({ code: 255 })
    await expect.poll(() => alive(Number(cut.text()))).toBe(false)
    expect(await run({ cmd: "true" })).toMatchObject({ code: 255 })
  }, 30_000)

  it("reads the command line the way ssh does", () => {
    expect(parseExecArgs(["--cwd", "/w", "--timeout=2", "gpu", "git", "status"])).toEqual({
      tty: false,
      alias: "gpu",
      cmd: "git status",
      cwd: "/w",
      timeoutMs: 2000,
    })
    expect(parseExecArgs(["-t", "gpu", "cd '/a b' && exec sh -l"])).toMatchObject({
      tty: true,
      cmd: "cd '/a b' && exec sh -l",
    })
    expect(parseExecArgs(["gpu"])).toBeTypeOf("string")
    expect(parseExecArgs(["--bogus", "gpu", "ls"])).toBeTypeOf("string")
    expect(parseExecArgs(["--help"])).toEqual({ help: true })
    expect(parseExecArgs(["--cwd", "/w", "-h", "gpu", "ls"])).toEqual({ help: true })
    expect(parseExecArgs(["gpu", "ls", "--help"])).toMatchObject({ alias: "gpu", cmd: "ls --help" })
    expect(parseExecArgs(["gpu", "--", "ls", "-h"])).toMatchObject({ alias: "gpu", cmd: "ls -h" })
    expect(parseExecArgs(["--", "gpu", "--help"])).toMatchObject({ alias: "gpu", cmd: "--help" })
  })
})
