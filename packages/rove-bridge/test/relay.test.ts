import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { RelayTunnelClient } from "@hsinsekai-nanami/client"
import { AccessDenied } from "../src/auth/cf-access.ts"
import { createPairingGate } from "../src/auth/pairing-gate.ts"
import type { SignIn } from "../src/auth/sign-in.ts"
import { claimRelay, holderClient, relayHolderPort, relayIngressDeps } from "../src/transport/relay.ts"
import type { BridgeDeps } from "../src/transport/server.ts"
import { startRelay } from "./relay-fixture.ts"
import { AUTH, TOKEN, connect, start, stopServers, upgradeStatus } from "./server-harness.ts"

const CODE = "c".repeat(43)
const cleanup: Array<() => void> = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  stopServers()
})

async function relayed() {
  const relay = startRelay()
  const root = mkdtempSync(join(tmpdir(), "rove-relay-web-"))
  writeFileSync(join(root, "index.html"), "<!doctype html><title>rove client</title>")
  const ingress = start({ tokenInQuery: true, web: { root } })
  const port = Number(new URL(ingress.url).port)
  const connected = Promise.withResolvers<void>()
  const agent = new RelayAgent({
    serverUrl: relay.url,
    code: CODE,
    localPort: port,
    quiet: true,
    onStateChange: (s) => s.state === "connected" && connected.resolve(),
  })
  agent.start()
  cleanup.push(() => agent.stop(), relay.stop)
  await connected.promise
  return relay
}

function tunnel(server: string, code = CODE): RelayTunnelClient {
  const client = new RelayTunnelClient({ serverUrl: server, code, quiet: true })
  cleanup.push(() => client.close())
  return client
}

function call(sock: Awaited<ReturnType<RelayTunnelClient["openSocket"]>>, op: string) {
  const reply = Promise.withResolvers<{ ok: boolean; result?: { protocol?: number } }>()
  sock.onmessage = (data) => {
    const frame = JSON.parse(String(data))
    if (frame.id === 1) reply.resolve(frame)
  }
  sock.send(JSON.stringify({ id: 1, op, args: {} }))
  return reply.promise
}

describe("--preset relay", () => {
  test("a browser reaches the bridge through the E2E tunnel: the page and an authenticated socket", async () => {
    const relay = await relayed()
    const client = tunnel(relay.url)
    await client.connect()
    expect((await client.fetch("/")).text()).toContain("rove client")
    const sock = await client.openSocket(`/ws?token=${TOKEN}`)
    const hello = await call(sock, "hello")
    expect(hello.ok).toBe(true)
    expect(typeof hello.result?.protocol).toBe("number")
  })

  test("the tunnel does not replace the bridge token: the ingress refuses a missing or wrong one", async () => {
    const ingress = start({ tokenInQuery: true })
    expect(await upgradeStatus(`${ingress.url}ws`)).toBe(401)
    expect(await upgradeStatus(`${ingress.url}ws?token=${"x".repeat(43)}`)).toBe(401)
  })

  test("in the open sign-in mode a relayed socket still needs the token, though it dials from loopback", async () => {
    const open = { opens: () => true } as unknown as SignIn
    expect(await upgradeStatus(`${start({ signIn: open }).url}ws`)).not.toBe(401)
    const ingress = start(relayIngressDeps({ signIn: open } as BridgeDeps))
    expect(await upgradeStatus(`${ingress.url}ws`)).toBe(401)
  })

  test("a wrong pairing code never reaches this bridge", async () => {
    const relay = await relayed()
    await expect(tunnel(relay.url, "d".repeat(43)).connect()).rejects.toThrow()
  })
})

test("one relay agent per home: a live holder keeps it, a dead one's claim is taken over", () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-relay-claim-"))
  expect(claimRelay(dir, process.pid)).toBe(true)
  expect(claimRelay(dir, process.pid + 1)).toBe(false)
  expect(claimRelay(dir, process.pid)).toBe(true)
  const dead = Bun.spawnSync(["true"]).pid
  writeFileSync(join(dir, "relay-agent.pid"), String(dead))
  expect(claimRelay(dir, process.pid)).toBe(true)
})

test("a claim left by a crashed bridge is taken over when its pid now belongs to another process", () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-relay-claim-"))
  writeFileSync(join(dir, "relay-agent.pid"), `${process.ppid}\nMon Jan  1 00:00:00 2024`)
  expect(claimRelay(dir, process.pid)).toBe(true)
})

describe("two rove --web on one computer", () => {
  const denyAll = {
    verify: async () => {
      throw new AccessDenied("missing Cf-Access-Jwt-Assertion header")
    },
  }

  test("a relayed phone is not asked for a Cloudflare Access token: Access guards cloudflared, not the relay", async () => {
    const ingress = start(relayIngressDeps({ token: TOKEN, access: denyAll } as unknown as BridgeDeps))
    expect(await upgradeStatus(`${ingress.url}ws?token=${TOKEN}`)).toBe(101)
  })

  test("the one without the relay pairs through the one holding it, and the approval shows on both", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-relay-holder-"))
    const devicesPath = join(dir, "devices.json")
    const gate = createPairingGate({
      devicesPath,
      pairWithinMs: 60_000,
      newDeviceName: () => "phone-new",
      interactive: false,
      log: () => {},
    })
    const minted = {
      link: "rove://pair",
      device: "phone-1",
      server: "https://relay.test",
      code: "ABCD2345",
      expiresAt: "",
    }
    const holder = start(relayIngressDeps({ access: denyAll, pairingGate: gate, pairPhone: () => minted } as never))
    writeFileSync(join(dir, "relay-ingress"), `${process.ppid}\n${new URL(holder.url).port}`)
    const other = start({
      pairPhone: () => {
        throw new Error("only the relay holder can pair")
      },
      relayHolder: () => {
        const port = relayHolderPort(dir)
        return port === null ? null : holderClient(port, TOKEN)
      },
    })
    const page = await connect(other.url, AUTH)

    expect((await page.call("phone.pair")).result).toEqual(minted)
    gate.claim("0123456789abcdef0123456789abcdef", { name: "studio" })
    const { pending, pushed } = (await page.call("pairing.pending")).result as {
      pending: { id: string }[]
      pushed: boolean
    }
    expect(pushed).toBe(false)
    expect(pending.length).toBe(1)
    expect((await page.call("pairing.decide", { id: pending[0]?.id, allow: true })).result).toEqual({ decided: true })
    expect(gate.list()).toEqual([])
  })
})
