import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  addDevice,
  deviceOf,
  listDevices,
  loadOrCreateToken,
  noteDeviceSeen,
  pruneUnpaired,
  revokeDevice,
  startupCredentials,
} from "../src/auth/auth.ts"
import { CredentialSockets } from "../src/auth/credential-sockets.ts"
import { parseBridgeArgs } from "../src/cli-args.ts"
import { PHONE_PAIR_WINDOW_MS, pairedPhones } from "../src/transport/relay.ts"
import { TOKEN, connect, start, stopServers } from "./server-harness.ts"

afterEach(stopServers)

describe("per-device tokens", () => {
  test("each device gets its own token, stored only as a hash, revoked alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-devices-"))
    try {
      const path = join(dir, "devices.json")
      const phone = addDevice(path, "phone")
      const laptop = addDevice(path, "laptop")
      expect(deviceOf(path, phone)).toBe("phone")
      expect(deviceOf(path, laptop)).toBe("laptop")
      expect(deviceOf(path, "nope")).toBeNull()
      expect(readFileSync(path, "utf8")).not.toContain(phone)
      expect(revokeDevice(path, "phone")).toBe(true)
      expect(deviceOf(path, phone)).toBeNull()
      expect(deviceOf(path, laptop)).toBe("laptop")
      expect(listDevices(path).map((d) => d.name)).toEqual(["laptop"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("--rotate-token signs out every device too; a plain restart keeps them", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-rotate-"))
    try {
      const tokenPath = join(dir, "token")
      const devicesPath = join(dir, "devices.json")
      const oldShared = loadOrCreateToken(tokenPath)
      const phone = addDevice(devicesPath, "phone")
      const browser = addDevice(devicesPath, "web-login-20261101-120000")

      const restart = startupCredentials({ tokenPath, devicesPath, rotate: false })
      expect(restart.sharedToken).toBe(oldShared)
      expect(deviceOf(devicesPath, phone)).toBe("phone")

      const rotated = startupCredentials({ tokenPath, devicesPath, rotate: true, device: "tablet" })
      expect(rotated.sharedToken).not.toBe(oldShared)
      expect(rotated.revoked).toBe(2)
      expect(deviceOf(devicesPath, phone)).toBeNull()
      expect(deviceOf(devicesPath, browser)).toBeNull()
      expect(deviceOf(devicesPath, rotated.token)).toBe("tablet")
      expect(listDevices(devicesPath).map((d) => d.name)).toEqual(["tablet"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("the flags parse into one-shot actions", () => {
    expect(parseBridgeArgs(["--device", "phone"])).toMatchObject({ device: "phone", action: "serve" })
    expect(parseBridgeArgs(["--revoke-device", "phone"])).toMatchObject({ device: "phone", action: "revoke-device" })
    expect(parseBridgeArgs(["--list-devices"]).action).toBe("list-devices")
    expect(parseBridgeArgs(["--setup"]).action).toBe("setup")
  })

  test("the bridge accepts a device's token as well as the shared one, and refuses others", async () => {
    const h = start({ deviceOf: (t) => (t === "d".repeat(43) ? "phone" : null) })
    const shared = await connect(h.url, { Authorization: `Bearer ${TOKEN}` })
    expect((await shared.call("hello")).ok).toBe(true)
    const device = await connect(h.url, { Authorization: `Bearer ${"d".repeat(43)}` })
    expect((await device.call("hello")).ok).toBe(true)
    await expect(connect(h.url, { Authorization: `Bearer ${"x".repeat(43)}` })).rejects.toThrow()
  })

  test("Settings lists the paired phones with when they were seen, and forgetting one ends its socket", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-phones-"))
    try {
      const path = join(dir, "devices.json")
      const phoneToken = addDevice(path, "phone-20261128-010000", new Date(), PHONE_PAIR_WINDOW_MS)
      addDevice(path, "phone-20261128-020000", new Date(), PHONE_PAIR_WINDOW_MS)
      addDevice(path, "web-login-20261128-030000")
      const sockets = new CredentialSockets()
      const h = start({ deviceOf: (t) => deviceOf(path, t), sockets, phones: pairedPhones(path, sockets) })
      const phone = await connect(h.url, { Authorization: `Bearer ${phoneToken}` })
      await phone.call("hello", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)" })
      const admin = await connect(h.url, { Authorization: `Bearer ${TOKEN}` })
      const listed = (await admin.call("phone.list")).result as { phones: Array<Record<string, unknown>> }
      expect(listed.phones.map((p) => [p.device, p.connected, typeof p.lastSeenAt, p.userAgent])).toEqual([
        ["phone-20261128-010000", true, "string", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)"],
      ])
      const closed = Promise.withResolvers<number>()
      phone.ws.onclose = (e) => closed.resolve(e.code)
      expect((await admin.call("phone.forget", { device: "web-login-20261128-030000" })).result).toEqual({
        forgotten: false,
      })
      expect((await admin.call("phone.forget", { device: "phone-20261128-010000" })).result).toEqual({
        forgotten: true,
      })
      expect(await closed.promise).toBe(4401)
      expect(deviceOf(path, phoneToken)).toBeNull()
      expect(listDevices(path).map((d) => d.name)).toEqual(["phone-20261128-020000", "web-login-20261128-030000"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a phone code never scanned stops working after its window; a connected one, a web login and an older token stay", () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-pair-window-"))
    try {
      const path = join(dir, "devices.json")
      const minted = new Date("2026-11-28T12:00:00Z")
      const at = (ms: number) => new Date(minted.getTime() + ms)
      const unscanned = addDevice(path, "phone-a", minted, PHONE_PAIR_WINDOW_MS)
      const scanned = addDevice(path, "phone-b", minted, PHONE_PAIR_WINDOW_MS)
      const older = addDevice(path, "phone-c", minted)
      const login = addDevice(path, "web-login-x", minted)
      noteDeviceSeen(path, "phone-b", undefined, at(60_000))

      expect(deviceOf(path, unscanned, at(PHONE_PAIR_WINDOW_MS - 1))).toBe("phone-a")
      const late = at(PHONE_PAIR_WINDOW_MS)
      expect(deviceOf(path, unscanned, late)).toBeNull()
      expect(deviceOf(path, scanned, late)).toBe("phone-b")
      expect(deviceOf(path, older, late)).toBe("phone-c")
      expect(deviceOf(path, login, late)).toBe("web-login-x")

      expect(pruneUnpaired(path, late).map((d) => d.name)).toEqual(["phone-b", "phone-c", "web-login-x"])
      expect(listDevices(path).map((d) => d.name)).toEqual(["phone-b", "phone-c", "web-login-x"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("re-pairing the same phone in the Rove app replaces its row; a browser without a device id does not", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-repair-"))
    try {
      const path = join(dir, "devices.json")
      const sockets = new CredentialSockets()
      const h = start({ deviceOf: (t) => deviceOf(path, t), sockets, phones: pairedPhones(path, sockets) })
      const app =
        "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148 RoveApp/2026112807 (iPhone17,3; 3fa9c1d2)"
      const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Mobile/15E148 Safari/604.1"
      let minted = Date.parse("2026-11-28T12:00:00Z")
      const pairOn = async (name: string, userAgent: string) => {
        minted += 60_000
        const ws = await connect(h.url, { Authorization: `Bearer ${addDevice(path, name, new Date(minted))}` })
        await ws.call("hello", { userAgent })
        return ws
      }
      const old = await pairOn("phone-1", app)
      const closed = Promise.withResolvers<number>()
      old.ws.onclose = (e) => closed.resolve(e.code)
      await pairOn("phone-2", app)
      expect(await closed.promise).toBe(4401)
      await pairOn("phone-3", safari)
      await pairOn("phone-4", safari)
      expect(listDevices(path).map((d) => d.name)).toEqual(["phone-2", "phone-3", "phone-4"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("devices.json with two writers", () => {
  test("a revoke from one process survives the bridge marking another device seen at the same time", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-devices-race-"))
    try {
      const path = join(dir, "devices.json")
      const phone = addDevice(path, "phone")
      addDevice(path, "laptop")
      const auth = join(import.meta.dir, "../src/auth/auth.ts")
      const bridge = Bun.spawn(
        [
          process.execPath,
          "-e",
          `const { noteDeviceSeen } = await import(${JSON.stringify(auth)})
          noteDeviceSeen(${JSON.stringify(path)}, "laptop")
          console.log("ready")
          for (let i = 0; i < 3000; i++) noteDeviceSeen(${JSON.stringify(path)}, "laptop")`,
        ],
        { stdout: "pipe", stderr: "inherit" },
      )
      const reader = bridge.stdout.getReader()
      await reader.read()

      expect(revokeDevice(path, "phone")).toBe(true)
      expect(await bridge.exited).toBe(0)

      expect(deviceOf(path, phone)).toBeNull()
      expect(listDevices(path).map((d) => d.name)).toEqual(["laptop"])
      expect(listDevices(path)[0]?.lastSeenAt).toBeDefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
