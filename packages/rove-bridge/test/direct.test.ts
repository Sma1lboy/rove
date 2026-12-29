import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { createSocket } from "node:dgram"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { addDevice, deviceOf, revokeDevice } from "../src/auth/auth.ts"
import { CredentialSockets } from "../src/auth/credential-sockets.ts"
import { GUEST_TOKEN_PREFIX } from "../src/auth/guest.ts"
import { PARTICIPANT_TOKEN_PREFIX } from "../src/auth/participants.ts"
import { newRoomKey, openRoom } from "../src/auth/room.ts"
import { createSignIn } from "../src/auth/sign-in.ts"
import { DirectHub, type DirectLimits, directIngressDeps } from "../src/transport/direct/hub.ts"
import { LocalPortProxy } from "../src/transport/local-proxy.ts"
import { relayIngressDeps } from "../src/transport/relay.ts"
import type { BridgeDeps } from "../src/transport/server-types.ts"
import { goDirect, offerOf, postOffer } from "./direct-peer.ts"
import { AUTH, start, stopServers, upgradeStatus } from "./server-harness.ts"

afterEach(stopServers)

function bridge(opts: { limits?: Partial<DirectLimits>; extra?: Partial<BridgeDeps> } = {}) {
  const devicesPath = join(mkdtempSync(join(tmpdir(), "rove-direct-")), "devices.json")
  const sockets = new CredentialSockets()
  const state = { on: true, inner: "" }
  const hub = new DirectHub({
    enabled: () => state.on,
    ingress: () => {
      const { direct: _unused, ...inner } = directIngressDeps(deps as BridgeDeps)
      state.inner = start(inner).url
      return Number(new URL(state.inner).port)
    },
    log: () => {},
    limits: opts.limits,
  })
  const deps: Partial<BridgeDeps> = {
    sockets,
    deviceOf: (token) => deviceOf(devicesPath, token),
    direct: hub,
    ...opts.extra,
  }
  const { url } = start(deps)
  return { url, hub, state, sockets, devicesPath, deps }
}

const refused = async (res: Response, status: number) => {
  expect(res.status).toBe(status)
  expect(await res.text()).not.toMatch(/candidate|\d+\.\d+\.\d+\.\d+/)
}

describe("who gets a direct connection", () => {
  test("nobody without a good token, and no address is given away", async () => {
    const b = bridge()
    const { sdp } = await offerOf()
    await refused(await postOffer(b.url, sdp), 401)
    await refused(await postOffer(b.url, sdp, { Authorization: `Bearer ${"x".repeat(43)}` }), 401)
    await refused(await postOffer(`${b.url}`, sdp, { ...AUTH, Origin: "https://elsewhere.example" }), 403)
    expect(b.hub.size).toBe(0)
    expect(b.state.inner).toBe("")
  })

  test("nobody while the setting is off", async () => {
    const b = bridge()
    b.state.on = false
    await refused(await postOffer(b.url, (await offerOf()).sdp, AUTH), 404)
    expect(b.state.inner).toBe("")
  })

  test("a browser let in only because it is on this computer has to use the plain way", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-direct-"))
    const signIn = createSignIn({
      bridgeDir: dir,
      configPath: join(dir, "config.json"),
      plain: true,
      leaveOpen: () => "",
    })
    const b = bridge({ extra: { signIn } })
    expect(await upgradeStatus(b.url)).toBe(101)
    await refused(await postOffer(b.url, (await offerOf()).sdp), 401)
  })

  test("the entrance the relay's traffic comes in at has no such door", async () => {
    const b = bridge()
    const { url } = start(relayIngressDeps(b.deps as BridgeDeps))
    const res = await postOffer(url, (await offerOf()).sdp, AUTH)
    await refused(res, 426)
  })
})

describe("a link given to someone else", () => {
  for (const prefix of [GUEST_TOKEN_PREFIX, PARTICIPANT_TOKEN_PREFIX])
    test(`${prefix}… gets no direct connection, in its own room or at the bridge`, async () => {
      const b = bridge()
      const { key, token } = newRoomKey(prefix)
      let port = 0
      const tunnel = (_code: string, at: number) => {
        port = at
        return { stop: () => {} }
      }
      const web = { root: mkdtempSync(join(tmpdir(), "rove-direct-")) }
      const host = { web, server: () => "https://relay.example", tunnel }
      const room = openRoom(host, key, { ops: new Set(["hello"]), answer: async () => null })
      const headers = { Authorization: `Bearer ${token}` }
      const { sdp } = await offerOf()
      await refused(await postOffer(`ws://127.0.0.1:${port}/`, sdp, headers), 404)
      room.stop()
      await refused(await postOffer(b.url, sdp, headers), 401)
      expect(b.hub.size).toBe(0)
    })
})

describe("a direct connection", () => {
  test("carries the same requests, counts as remote and keeps the page's address", async () => {
    const localProxy = new LocalPortProxy({ log: () => {} })
    const opened = spyOn(localProxy, "openFor")
    const b = bridge({ extra: { publicHost: "rove.example.com", localProxy } })
    const line = await goDirect(b.url, { ...AUTH, Origin: "https://rove.example.com" })
    const hello = await line.call("hello", { pieces: true, note: "界🙂".repeat(20_000) })
    expect(hello.ok).toBe(true)
    expect(hello.result?.peer).toEqual({ surface: "web", local: false })
    expect((await line.call("browser.proxyGrant", { port: 5173 })).ok).toBe(true)
    expect(opened.mock.calls[0]?.[2]).toMatchObject({ origin: "https://rove.example.com", relayed: false })
    expect(b.hub.size).toBe(1)
  })

  test("its inner entrance asks for the token even on a bridge this computer opens freely", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-direct-"))
    const signIn = createSignIn({
      bridgeDir: dir,
      configPath: join(dir, "config.json"),
      plain: true,
      leaveOpen: () => "",
    })
    const b = bridge({ extra: { signIn } })
    await goDirect(b.url, AUTH)
    expect(b.state.inner).not.toBe(b.url)
    expect(await upgradeStatus(`${b.state.inner}ws`)).toBe(401)
    expect(await upgradeStatus(`${b.state.inner}ws`, AUTH)).toBe(101)
    expect((await fetch(`${b.state.inner.replace("ws://", "http://")}auth`, { headers: AUTH })).status).toBe(404)
  })

  test("ends at once when its device is signed out, and cannot start again", async () => {
    const b = bridge()
    const auth = { Authorization: `Bearer ${addDevice(b.devicesPath, "phone-1")}` }
    const line = await goDirect(b.url, auth)
    await line.call("hello")
    revokeDevice(b.devicesPath, "phone-1")
    expect(b.sockets.closeCredential("phone-1")).toBe(1)
    expect(await line.closed).toBe(4401)
    expect(b.hub.size).toBe(0)
    await refused(await postOffer(b.url, (await offerOf()).sdp, auth), 401)
  })

  test("ends when the setting is turned off, and after its longest life", async () => {
    const b = bridge({ limits: { lifeMs: 700 } })
    const off = await goDirect(b.url, AUTH)
    b.hub.closeAll()
    expect(await off.closed).toBe(1001)
    const old = await goDirect(b.url, AUTH)
    expect(await old.closed).toBe(1001)
    expect(b.hub.size).toBe(0)
  })
})

describe("what a caller cannot do", () => {
  test("hold a place without finishing the handshake, or take more than there are", async () => {
    const b = bridge({ limits: { peers: 2, handshakeMs: 400 } })
    const offers = await Promise.all([offerOf(), offerOf(), offerOf()])
    expect((await postOffer(b.url, offers[0].sdp, AUTH)).status).toBe(200)
    expect((await postOffer(b.url, offers[1].sdp, AUTH)).status).toBe(200)
    await refused(await postOffer(b.url, offers[2].sdp, AUTH), 503)
    const gone = Promise.withResolvers<void>()
    const look = setInterval(() => b.hub.size === 0 && gone.resolve(), 20)
    await gone.promise
    clearInterval(look)
    expect((await postOffer(b.url, (await offerOf()).sdp, AUTH)).status).toBe(200)
  })

  test("answer for someone else: a certificate the offer did not name is turned away", async () => {
    const b = bridge({ limits: { handshakeMs: 1500 } })
    const { pc, dc, sdp } = await offerOf()
    const forged = sdp.replace(
      /(a=fingerprint:sha-256 )(\S\S)/,
      (_all, head, byte) => `${head}${byte === "00" ? "11" : "00"}`,
    )
    let opened = false
    dc.stateChanged.subscribe((state) => {
      opened ||= state === "open"
    })
    const res = await postOffer(b.url, forged, AUTH)
    expect(res.status).toBe(200)
    await pc.setRemoteDescription({ type: "answer", sdp: ((await res.json()) as { sdp: string }).sdp })
    const gone = Promise.withResolvers<void>()
    const look = setInterval(() => b.hub.size === 0 && gone.resolve(), 20)
    await gone.promise
    clearInterval(look)
    expect(opened).toBe(false)
  })

  test("bring the bridge down with a broken offer, message or packet", async () => {
    const b = bridge()
    const { sdp } = await offerOf()
    const bad = [
      "",
      "v=0",
      sdp.replace(/a=fingerprint.*\r\n/g, ""),
      `${sdp}m=audio 9 RTP/AVP 0\r\n`,
      "x".repeat(20_000),
    ]
    for (const text of bad) await refused(await postOffer(b.url, text, AUTH), 400)
    const post = (body: string) =>
      fetch(`${b.url.replace("ws://", "http://")}rtc`, { method: "POST", headers: AUTH, body })
    for (const body of ["", "null", "{", "[]", '{"sdp":5}']) await refused(await post(body), 400)

    for (const send of [
      (dc: Awaited<ReturnType<typeof goDirect>>["dc"]) => dc.send(Buffer.from([1, 2, 3])),
      (dc: Awaited<ReturnType<typeof goDirect>>["dc"]) => dc.send("no such kind"),
      (dc: Awaited<ReturnType<typeof goDirect>>["dc"]) => {
        for (let i = 0; i < 600; i++) dc.send(`+${"x".repeat(16 * 1024)}`)
      },
    ]) {
      const line = await goDirect(b.url, AUTH)
      send(line.dc)
      expect(await line.closed).toBe(1001)
    }
    const line = await goDirect(b.url, AUTH)
    line.dc.send("={ not json")
    const answer = await postOffer(b.url, sdp, AUTH)
    const at = /candidate:\S+ 1 udp \d+ (\d+\.\d+\.\d+\.\d+) (\d+)/i.exec(
      ((await answer.json()) as { sdp: string }).sdp,
    )
    const udp = createSocket("udp4")
    for (let i = 0; i < 300; i++) {
      const junk = Buffer.from(Array.from({ length: 1 + (i % 90) }, (_, n) => (i * 31 + n * 17) & 255))
      if (i % 3 === 0) junk[0] = 22
      if (i % 3 === 1) junk[0] = 0
      udp.send(junk, Number(at?.[2]), at?.[1])
    }
    expect((await line.call("hello")).ok).toBe(true)
    udp.close()
  }, 30_000)
})
