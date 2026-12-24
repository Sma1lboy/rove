import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { type Socket, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type AttachContext, type ManagedSurface, attachManagedSurface, typeInto } from "../src/ghostty/ghostty-attach"
import { PtyDirectClient } from "../src/ghostty/pty-direct-client"

const undo: Array<() => unknown> = []
afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step()
})

async function until(probe: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !probe(); i++) await Bun.sleep(5)
  expect(probe()).toBe(true)
}

async function world() {
  const dir = mkdtempSync(join(tmpdir(), "rove-late-"))
  const socketPath = join(dir, "pty.sock")
  const before = process.env.ROVE_PTY_SOCKET_PATH
  process.env.ROVE_PTY_SOCKET_PATH = socketPath
  undo.push(() => {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_PTY_SOCKET_PATH")
    else process.env.ROVE_PTY_SOCKET_PATH = before
    rmSync(dir, { recursive: true, force: true })
  })
  const host = { moving: false, pid: 42, typed: [] as string[], refused: 0, sockets: new Set<Socket>() }
  const server = createServer((sock) => {
    host.sockets.add(sock)
    sock.on("close", () => host.sockets.delete(sock))
    let buf = ""
    sock.on("data", (chunk) => {
      buf += chunk
      const lines = buf.split("\n")
      buf = lines.pop() ?? ""
      for (const line of lines) {
        const { id, name, payload } = JSON.parse(line)
        let reply: unknown = {}
        if (name === "pty.list") reply = { sessions: [{ key: "T::tab-1", alive: true, cwd: dir }] }
        if (name === "pty.open") reply = { alive: true, pid: host.pid, replay: "" }
        if (name === "pty.write") {
          if (host.moving) host.refused++
          else host.typed.push(payload.data)
          reply = { written: !host.moving }
        }
        sock.write(`${JSON.stringify({ type: "response", id, payload: reply })}\n`)
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(socketPath, resolve))
  undo.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const directPty = new PtyDirectClient()
  undo.push(() => directPty.dispose())
  const surface: ManagedSurface = {
    id: "s",
    taskId: "T",
    tabId: "tab-1",
    stream: "T::tab-1",
    cols: 80,
    rows: 24,
    scale: 2,
    transport: "none",
    directHandle: null,
    attached: false,
    live: false,
    visible: true,
    lastHiddenAt: null,
    lastAppearanceKey: "",
    generation: 0,
    held: null,
    kept: null,
    destroyed: false,
  }
  const ctx = {
    directPty,
    feedBytes: () => {},
    emit: () => {},
    markDirectAttached: () => {},
    log: () => {},
    onDirectLost: () => {},
  } as unknown as AttachContext
  const attach = () => attachManagedSurface(ctx, surface, () => {})
  const type = (data: string) => typeInto(directPty, surface, data)
  const move = async (pid: number) => {
    for (const sock of host.sockets) sock.destroy()
    await until(() => !surface.live)
    host.moving = false
    host.pid = pid
  }
  await attach()
  expect(surface.live).toBe(true)
  return { host, attach, type, move }
}

test("keys typed while the terminal host is replaced arrive once, in order", async () => {
  const { host, attach, type, move } = await world()
  type("a")
  await until(() => host.typed.length === 1)
  host.moving = true
  type("b")
  type("c")
  await until(() => host.refused === 2)
  await Bun.sleep(5)
  await move(42)
  type("d")
  await attach()
  type("e")
  await until(() => host.typed.length === 5)
  expect(host.typed).toEqual(["a", "b", "c", "d", "e"])
})

test("keys meant for a session that is gone are not typed into the one that took its place", async () => {
  const { host, attach, type, move } = await world()
  host.moving = true
  type("rm")
  await until(() => host.refused === 1)
  await Bun.sleep(5)
  await move(43)
  type("x")
  await attach()
  type("y")
  await until(() => host.typed.length === 1)
  expect(host.typed).toEqual(["y"])
})
