import { createHash } from "node:crypto"
import { chmodSync, mkdtempSync, rmSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import { startMachineRelayHost } from "@sma1lboy/rove-core/machines/relay/host.ts"
import { RelayLink, ensureRelayForwards, stopRelayForwards } from "@sma1lboy/rove-core/machines/relay/link.ts"
import { joinPairing, offerPairing } from "@sma1lboy/rove-core/machines/relay/pair.ts"
import {
  newPairingId,
  readHostPairings,
  relayDir,
  removeHostPairing,
  saveHostPairing,
  saveLink,
} from "@sma1lboy/rove-core/machines/relay/store.ts"
import { newPairingCode, normalizePairingCode } from "@sma1lboy/rove-core/machines/relay/wire.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { afterAll, describe, expect, it } from "vitest"
import { type WebSocket, WebSocketServer } from "ws"
import { relayGate } from "../../src/machines/relay-gate.ts"

// The hosted relay's wire protocol (packages/rove-relay), in-process: one agent per room,
// each client socket a tunnel id.
function startRelay(): Promise<{ url: string; close(): void }> {
  const agents = new Map<string, WebSocket>()
  const clients = new Map<string, { ws: WebSocket; th: string }>()
  let next = 0
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" })
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "/", "http://x")
    const phone = /^\/c\/([A-Za-z0-9_-]+)\/__alma_e2e__$/.exec(url.pathname)
    if (url.pathname === "/agent") {
      const th = url.searchParams.get("th") ?? ""
      ws.on("message", (raw) => {
        const frame = JSON.parse(String(raw))
        if (frame.t === "register") {
          agents.set(th, ws)
          ws.send(JSON.stringify({ t: "registered" }))
        } else if (frame.t === "wmsg") {
          const peer = clients.get(frame.id)?.ws
          peer?.send(frame.s ?? Buffer.from(frame.b, "base64"), { binary: frame.s === undefined })
        } else if (frame.t === "wclose") clients.get(frame.id)?.ws.close()
      })
      ws.on("close", () => {
        if (agents.get(th) !== ws) return
        agents.delete(th)
        for (const c of clients.values()) if (c.th === th) c.ws.close(1011)
      })
      return
    }
    if (!phone) return ws.close()
    const th = createHash("sha256")
      .update(phone[1] ?? "")
      .digest("hex")
    const agent = agents.get(th)
    if (!agent) return ws.close(4404)
    const id = `t${++next}`
    clients.set(id, { ws, th })
    agent.send(JSON.stringify({ t: "wopen", id, path: "/__alma_e2e__" }))
    ws.on("message", (raw, binary) => {
      const wire = binary ? { b: Buffer.from(raw as Buffer).toString("base64") } : { s: String(raw) }
      agents.get(th)?.send(JSON.stringify({ t: "wmsg", id, ...wire }))
    })
    ws.on("close", () => {
      clients.delete(id)
      agents.get(th)?.send(JSON.stringify({ t: "wclose", id }))
    })
  })
  return new Promise((resolve) =>
    wss.on("listening", () => {
      const port = (wss.address() as { port: number }).port
      resolve({ url: `http://127.0.0.1:${port}`, close: () => wss.close() })
    }),
  )
}

const dirs: string[] = []
const temp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "rr-"))
  dirs.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function fakeDaemon(path: string): { seen: { name: string; payload: unknown }[]; server: Server } {
  const seen: { name: string; payload: unknown }[] = []
  const server = createServer((conn) => {
    let buf = ""
    conn.on("data", (chunk) => {
      buf += chunk
      for (let nl = buf.indexOf("\n"); nl !== -1; nl = buf.indexOf("\n")) {
        const frame = JSON.parse(buf.slice(0, nl))
        buf = buf.slice(nl + 1)
        seen.push({ name: frame.name, payload: frame.payload })
        conn.write(
          `${JSON.stringify({ type: "response", id: frame.id, payload: { name: frame.name, echo: frame.payload } })}\n`,
        )
      }
    })
  })
  server.listen(path)
  return { seen, server }
}

describe("machine relay", () => {
  it("normalizes pairing codes", () => {
    expect(newPairingCode()).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/)
    expect(normalizePairingCode("abcd 1234")).toBe("ABCD-1234")
    expect(normalizePairingCode("abcd-12")).toBeNull()
  })

  it("pairs with a matching check code, then enforces the host's rules at the relay ingress", async () => {
    const relay = await startRelay()
    const host = temp()
    const controller = temp()
    const code = newPairingCode()
    let shownOnController = ""
    const waiting = Promise.withResolvers<void>()
    const offer = offerPairing({
      server: relay.url,
      code,
      ttlMs: 30_000,
      rove: "1.0.0",
      home: host,
      approve: async (peer, check) => peer.name === "laptop" && check === shownOnController,
      onState: (state) => state === "registered" && waiting.resolve(),
    })
    await waiting.promise
    const joined = await joinPairing({
      server: relay.url,
      code,
      rove: "1.0.0",
      name: "laptop",
      onCheck: (check) => {
        shownOnController = check
      },
    })
    const offered = await offer
    expect(offered.ok).toBe(true)
    expect(joined.ok).toBe(true)
    if (!joined.ok || !offered.ok) return
    expect(joined.id).toBe(offered.id)
    expect(readHostPairings(host)[joined.id]?.secret).toBe(joined.secret)

    const daemonPath = join(host, "d.sock")
    const daemon = fakeDaemon(daemonPath)
    let denied = ["lifecycle"]
    const stop = startMachineRelayHost({
      daemonSocket: daemonPath,
      ptySocket: join(host, "p.sock"),
      authorize: relayGate(() => denied),
      home: host,
      log: () => {},
    })
    saveLink(joined.id, { secret: joined.secret, server: relay.url, hostName: joined.hostName }, controller)
    const config: MachineConfig = {
      host: "",
      auth: { kind: "key" },
      relay: { id: joined.id, server: relay.url, hostName: joined.hostName },
    }
    await expect.poll(() => ensureRelayForwards("gpu", config, controller), { timeout: 10_000 }).toBe(true)

    const client = new RoveDaemonClient(localDaemonSocketPath("gpu", controller, config))
    const invoked = await client.request<{ echo: Record<string, unknown> }>("api.invoke", {
      verb: "list",
      forwarded: false,
      from: "spoofed",
    })
    expect(invoked.echo).toMatchObject({ verb: "list", forwarded: true, from: "relay:laptop" })
    await expect(client.request("task.delete", { taskId: "x" })).rejects.toMatchObject({ name: "RelayDenied" })
    await expect(client.request("daemon.stop", {})).rejects.toMatchObject({ name: "RelayDenied" })
    expect(daemon.seen.map((s) => s.name)).not.toContain("task.delete")
    expect(daemon.seen.map((s) => s.name)).not.toContain("daemon.stop")
    const subscribed = await client.request<{ echo: { channels: string[] } }>("subscribe", { role: "gui" })
    expect(subscribed.echo.channels).toContain("task.snapshot")
    expect(subscribed.echo.channels).not.toContain("state")
    expect(subscribed.echo.channels).not.toContain("machines")
    const narrowed = await client.request<{ echo: { channels: string[] } }>("subscribe", {
      channels: ["ui-prefs", "engine-state"],
    })
    expect(narrowed.echo.channels).toEqual(["engine-state"])
    const subscribes = daemon.seen.filter((s) => s.name === "subscribe").length
    for (const channels of [[], ["state", "machines"], [42, ["engine-state"], null]]) {
      await expect(client.request("subscribe", { channels })).rejects.toMatchObject({ name: "RelayDenied" })
    }
    expect(daemon.seen.filter((s) => s.name === "subscribe").length).toBe(subscribes)
    const hellos = daemon.seen.filter((s) => s.name === "hello").length
    denied = ["read"]
    await expect(client.request("hello", {})).rejects.toMatchObject({ name: "RelayDenied" })
    await expect(client.request("subscribe", {})).rejects.toMatchObject({ name: "RelayDenied" })
    denied = []
    await client.request("hello", {})

    // A forget the host cannot carry out is not acknowledged, and the pairing keeps working.
    chmodSync(join(relayDir(host), "hosts"), 0o500)
    const stuck = new RelayLink(relay.url, joined.secret)
    expect(await stuck.forget(3_000)).toBe(false)
    stuck.close()
    expect(() => removeHostPairing(joined.id, host)).toThrow()
    chmodSync(join(relayDir(host), "hosts"), 0o700)
    expect(readHostPairings(host)[joined.id]).toBeDefined()
    await client.request("hello", {})

    // The open connection is cut on its next frame, not at the host's next reconcile.
    removeHostPairing(joined.id, host)
    await expect(client.request("hello", {})).rejects.toBeDefined()
    expect(daemon.seen.filter((s) => s.name === "hello").length).toBe(hellos + 2)
    client.close()

    stopRelayForwards("gpu", controller)
    stop.stop()
    daemon.server.close()
    relay.close()
  }, 30_000)

  it("saves nothing when the host's person types another check code", async () => {
    const relay = await startRelay()
    const host = temp()
    const code = newPairingCode()
    const waiting = Promise.withResolvers<void>()
    const offer = offerPairing({
      server: relay.url,
      code,
      ttlMs: 30_000,
      rove: "1.0.0",
      home: host,
      approve: async () => false,
      onState: (state) => state === "registered" && waiting.resolve(),
    })
    await waiting.promise
    const joined = await joinPairing({ server: relay.url, code, rove: "1.0.0", name: "laptop" })
    expect(joined).toEqual({ ok: false, reason: "denied" })
    expect(await offer).toEqual({ ok: false, reason: "denied" })
    expect(readHostPairings(host)).toEqual({})
    relay.close()
  }, 30_000)

  it("an approval given after the code expired grants nothing", async () => {
    const relay = await startRelay()
    const host = temp()
    const code = newPairingCode()
    const waiting = Promise.withResolvers<void>()
    const expired = Promise.withResolvers<void>()
    const offer = offerPairing({
      server: relay.url,
      code,
      ttlMs: 1_000,
      rove: "1.0.0",
      home: host,
      approve: () => expired.promise.then(() => true),
      onState: (state) => state === "registered" && waiting.resolve(),
    })
    await waiting.promise
    const joining = joinPairing({ server: relay.url, code, rove: "1.0.0", name: "laptop" })
    expect(await offer).toEqual({ ok: false, reason: "expired" })
    expired.resolve()
    expect((await joining).ok).toBe(false)
    expect(readHostPairings(host)).toEqual({})
    relay.close()
  }, 30_000)

  it("answers only the first controller that uses a code", async () => {
    const relay = await startRelay()
    const host = temp()
    const code = newPairingCode()
    const waiting = Promise.withResolvers<void>()
    const asked = Promise.withResolvers<void>()
    const decide = Promise.withResolvers<boolean>()
    let approvals = 0
    const offer = offerPairing({
      server: relay.url,
      code,
      ttlMs: 30_000,
      rove: "1.0.0",
      home: host,
      approve: () => {
        approvals++
        asked.resolve()
        return decide.promise
      },
      onState: (state) => state === "registered" && waiting.resolve(),
    })
    await waiting.promise
    const first = joinPairing({ server: relay.url, code, rove: "1.0.0", name: "laptop" })
    await asked.promise
    const second = await joinPairing({ server: relay.url, code, rove: "1.0.0", name: "intruder" })
    expect(second.ok).toBe(false)
    decide.resolve(true)
    const joined = await first
    const offered = await offer
    expect(joined.ok && offered.ok && joined.id === offered.id).toBe(true)
    expect(approvals).toBe(1)
    expect(Object.values(readHostPairings(host)).map((p) => p.peerName)).toEqual(["laptop"])
    relay.close()
  }, 30_000)

  it("keeps each pairing's sockets and grant apart", () => {
    const home = temp()
    const a = newPairingId()
    const b = newPairingId()
    const via = (id: string) => ({ relay: { id, server: "https://relay.example", hostName: "h" } })
    expect(localDaemonSocketPath("gpu", home, via(a))).not.toBe(localDaemonSocketPath("gpu", home, via(b)))
    const pairing = { secret: "s".repeat(43), server: "https://relay.example", peerName: "p", createdAt: "" }
    saveHostPairing(a, pairing, home)
    saveHostPairing(b, pairing, home)
    removeHostPairing(a, home)
    saveHostPairing(b, { ...pairing, peerName: "q" }, home)
    expect(Object.keys(readHostPairings(home))).toEqual([b])
    expect(() => saveHostPairing("../x", pairing, home)).toThrow()
  })
})
