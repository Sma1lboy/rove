import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addDevice, deviceOf } from "../src/auth/auth.ts"
import { answerClaim } from "../src/auth/pair-code.ts"
import { createPairingGate } from "../src/auth/pairing-gate.ts"
import { describeAgent, normalizePairCode } from "../src/transport/protocol.ts"
import { AUTH, connect, start, stopServers, upgradeStatus } from "./server-harness.ts"

afterEach(stopServers)

const WINDOW = 15 * 60_000
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"

function gateIn(now: () => Date = () => new Date(), onChange?: () => void) {
  const devicesPath = join(mkdtempSync(join(tmpdir(), "gate-")), "devices.json")
  const gate = createPairingGate({
    devicesPath,
    pairWithinMs: WINDOW,
    newDeviceName: () => "phone-new",
    interactive: false,
    log: () => {},
    now,
    ...(onChange ? { onChange } : {}),
  })
  return { devicesPath, gate }
}

const claim = (id: string, userAgent = MAC_CHROME) =>
  new Request("http://x/pair/claim", { method: "POST", body: JSON.stringify({ id, userAgent, name: "studio" }) })
const GRANT = { server: "https://relay.test", code: "long-relay-code", name: "Mac mini" }
const ID = "0123456789abcdef0123456789abcdef"

describe("pairing needs a yes at the computer", () => {
  test("a request appearing or being answered is announced, so an open page need not poll", () => {
    let told = 0
    const { gate } = gateIn(undefined, () => told++)
    gate.claim(ID, {})
    expect(told).toBe(1)
    gate.claim(ID, {})
    expect(told).toBe(1)
    gate.decide(gate.list()[0]?.id ?? "", true)
    expect(told).toBe(2)
  })

  test("a scanned link gets no socket until the computer allows it", async () => {
    const { devicesPath, gate } = gateIn()
    const token = addDevice(devicesPath, "phone-1", new Date(), WINDOW)
    const { url } = start({ deviceOf: (presented) => deviceOf(devicesPath, presented), pairingGate: gate })
    const bearer = (t: string) => ({ Authorization: `Bearer ${t}` })
    const hello = () =>
      fetch(`${url.replace("ws://", "http://")}pair/hello`, {
        method: "POST",
        headers: bearer(token),
        body: JSON.stringify({ userAgent: MAC_CHROME }),
      }).then((r) => r.json() as Promise<{ state: string; verify?: string }>)

    expect(await upgradeStatus(url, bearer(token))).toBe(403)
    const waiting = await hello()
    expect(waiting.state).toBe("pending")

    const admin = await connect(url, AUTH)
    const { pending } = (await admin.call("pairing.pending")).result as { pending: { id: string; verify: string }[] }
    expect(pending.map((p) => p.verify)).toEqual([waiting.verify ?? ""])
    expect((await admin.call("pairing.decide", { id: pending[0]?.id, allow: true })).result).toEqual({ decided: true })

    expect((await hello()).state).toBe("approved")
    const phone = await connect(url, bearer(token))
    expect((await phone.call("pairing.decide", { id: "x", allow: true })).error?.code).toBe("FORBIDDEN")
  })

  test("refusing a scanned link kills its token", () => {
    const { devicesPath, gate } = gateIn()
    const token = addDevice(devicesPath, "phone-2", new Date(), WINDOW)
    gate.hello("phone-2", {})
    expect(gate.decide("phone-2", false)).toBe(true)
    expect(deviceOf(devicesPath, token)).toBeNull()
  })

  test("a typed code hands over nothing until the computer allows it, then once", async () => {
    const { devicesPath, gate } = gateIn()
    const where = async () => ({ ip: "203.0.113.7", place: "Shang\x9bhai" })
    const first = (await (await answerClaim(claim(ID), gate, GRANT, where)).json()) as Record<string, unknown>
    expect(first).toEqual({ state: "pending", verify: first.verify, name: "Mac mini" })

    const [request] = gate.list()
    expect(request).toMatchObject({ name: "studio", ip: "203.0.113.7", place: "Shanghai" })
    expect(gate.decide(request?.id ?? "", true)).toBe(true)

    const granted = (await (await answerClaim(claim(ID), gate, GRANT)).json()) as { token: string; code: string }
    expect(granted.code).toBe("long-relay-code")
    expect(deviceOf(devicesPath, granted.token)).toBe("phone-new")
    expect(gate.awaiting("phone-new")).toBe(false)

    const again = (await (await answerClaim(claim(ID), gate, GRANT)).json()) as { state: string }
    expect(again.state).toBe("pending")
  })

  test("a refused code request is told so and gets no token", async () => {
    const { devicesPath, gate } = gateIn()
    await answerClaim(claim(ID), gate, GRANT)
    gate.decide(gate.list()[0]?.id ?? "", false)
    expect(await (await answerClaim(claim(ID), gate, GRANT)).json()).toEqual({ state: "denied", name: "Mac mini" })
    expect(deviceOf(devicesPath, "anything")).toBeNull()
  })

  test("an unanswered request goes away with the pairing window", () => {
    let now = new Date("2026-12-03T10:00:00Z")
    const { devicesPath, gate } = gateIn(() => now)
    addDevice(devicesPath, "phone-3", now, WINDOW)
    gate.hello("phone-3", {})
    gate.claim(ID, {})
    expect(gate.list()).toHaveLength(2)
    now = new Date(now.getTime() + WINDOW + 1000)
    expect(gate.list()).toEqual([])
    expect(gate.awaiting("phone-3")).toBe(false)
  })

  test("a typed code forgives the letters people misread", () => {
    expect(normalizePairCode("k7qf-3mxp")).toBe("K7QF3MXP")
    expect(normalizePairCode("OIL0 1234")).toBe("01101234")
    expect(normalizePairCode("K7QF")).toBeNull()
  })

  test("the request names the browser and system it came from", () => {
    expect(describeAgent(MAC_CHROME)).toEqual({ device: "Mac", app: "Chrome 142", system: "macOS" })
    expect(describeAgent("RoveApp/26.5.1 (iPhone17,2; 9f3a2c1b8d7e4f60; 26.1)")).toEqual({
      device: "iPhone17,2",
      app: "Rove 26.5.1",
      system: "iOS 26.1",
    })
  })
})
