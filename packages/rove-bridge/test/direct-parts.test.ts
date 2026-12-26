import { expect, test } from "bun:test"
import { lanFirst, withoutNames } from "../src/transport/direct/candidates.ts"
import { joiner, pieces } from "../src/transport/direct/lines.ts"
import { asksOnThisComputer } from "../src/transport/direct/prompts-here.ts"

const line = (address: string) => `a=candidate:1 1 udp 2130706431 ${address} 5000 typ host`

test("a home network address is tried before a VPN's, whatever order they come in", () => {
  const sdp = ["v=0", line("100.101.7.8"), line("10.8.0.2"), line("192.168.1.5"), ""].join("\r\n")
  const order = [...lanFirst(sdp, new Set(["10.8.0.2"])).matchAll(/udp (\d+) (\S+)/g)]
    .map(([, priority, address]) => ({ priority: Number(priority), address }))
    .sort((a, b) => b.priority - a.priority)
  expect(order.map((c) => c.address)).toEqual(["192.168.1.5", "100.101.7.8", "10.8.0.2"])
  for (const { priority } of order) expect(priority).toBeLessThan(2 ** 31)
})

test("a browser's hidden name is dropped, so nothing is looked up on the network", () => {
  const sdp = ["v=0", line("4f1c.local"), line("192.168.1.5"), ""].join("\r\n")
  expect(withoutNames(sdp)).toBe(["v=0", line("192.168.1.5"), ""].join("\r\n"))
})

test("a long line arrives whole, a too long one is refused", () => {
  const text = "a🙂界".repeat(50_000)
  const cut = [...pieces(text)]
  for (const piece of cut) expect(Buffer.byteLength(piece)).toBeLessThan(64 * 1024)
  const got: string[] = []
  const join = joiner(text.length, (whole) => got.push(whole))
  expect(cut.every((piece) => join(Buffer.from(piece).toString()))).toBe(true)
  expect(join("=")).toBe(true)
  expect(got).toEqual([text, ""])
  expect(cut.every(joiner(1000, () => {}))).toBe(false)
})

test("direct is off by default only where the system would ask about it", () => {
  const mac = {
    platform: "darwin",
    release: "24.1.0",
    env: {},
    firewall: () => "Firewall is disabled. (State = 0)",
  } as const
  expect(asksOnThisComputer(mac)).toBe(false)
  expect(asksOnThisComputer({ ...mac, env: { XPC_SERVICE_NAME: "run.rove.web" } })).toBe(true)
  expect(asksOnThisComputer({ ...mac, env: { ROVE_WEB_STDIN_LEASE: "5000" } })).toBe(true)
  expect(asksOnThisComputer({ ...mac, release: "23.6.0", env: { XPC_SERVICE_NAME: "run.rove.web" } })).toBe(false)
  const guarded = (says: string) => (ask: string) => (ask === "--getglobalstate" ? "(State = 1)" : says)
  expect(asksOnThisComputer({ ...mac, firewall: guarded("Incoming connection to the application is permitted") })).toBe(
    false,
  )
  expect(asksOnThisComputer({ ...mac, firewall: guarded("not part of the firewall") })).toBe(true)
  expect(asksOnThisComputer({ ...mac, platform: "win32" })).toBe(true)
  expect(asksOnThisComputer({ ...mac, platform: "linux" })).toBe(false)
})
