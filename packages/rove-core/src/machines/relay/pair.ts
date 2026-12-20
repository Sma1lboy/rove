import { hostname } from "node:os"
import {
  GcmStream,
  b64uDecode,
  b64uEncode,
  concatBytes,
  deriveSessionKeys,
  generateEphemeral,
  sha256,
  timingSafeEqual,
} from "@hsinsekai-nanami/core"
import WebSocket from "ws"
import { homeDir } from "../../env.ts"
import { startAgentRoom } from "./agent-room.ts"
import { newPairingId, newPairingSecret, saveHostPairing } from "./store.ts"
import { clientUrl, openSocket, pairingRoomSecret, wireMessage } from "./wire.ts"

// Pairing handshake: ECDH (relay-kit's key schedule, keyed with the short code) plus a hash
// commitment, so a relay in the middle cannot pick keys that make both screens show the
// same check code. The host's person types the check code shown on the controller.

export interface PairRequest {
  readonly name: string
  readonly rove: string
}

type PairFrame =
  | { readonly t: "req"; readonly name: string; readonly rove: string }
  | { readonly t: "ok"; readonly id: string; readonly secret: string; readonly name: string; readonly rove: string }
  | { readonly t: "no" }
  | { readonly t: "got"; readonly id: string }

const NAME_MAX = 64
const enc = new TextEncoder()
const dec = new TextDecoder()

function cleanName(value: unknown): string {
  return typeof value === "string" ? value.replace(/[^\p{L}\p{N} ._@()-]/gu, "?").slice(0, NAME_MAX) : "?"
}

export async function checkCode(confirm: Uint8Array): Promise<string> {
  const digest = await sha256(concatBytes(enc.encode("rove-machine-pair/check"), confirm))
  const n = new DataView(digest.buffer, digest.byteOffset).getUint32(0) % 1_000_000
  const six = String(n).padStart(6, "0")
  return `${six.slice(0, 3)} ${six.slice(3)}`
}

interface Channel {
  onMessage(data: string | Uint8Array): void
  send(frame: PairFrame): Promise<void>
}

function pairChannel(opts: {
  readonly role: "controller" | "host"
  readonly code: string
  readonly send: (data: string | Uint8Array) => void
  readonly onCheck: (check: string) => void
  readonly onFrame: (frame: Record<string, unknown>) => void
  readonly onError: (reason: string) => void
}): Channel & { start(): Promise<void> } {
  const secret = pairingRoomSecret(opts.code)
  const nonce = crypto.getRandomValues(new Uint8Array(16))
  let eph: Awaited<ReturnType<typeof generateEphemeral>> | null = null
  let commit: Uint8Array | null = null
  let out: GcmStream | null = null
  let inbound: GcmStream | null = null
  let failed = false
  let chain = Promise.resolve()
  const fail = (reason: string): void => {
    if (failed) return
    failed = true
    opts.onError(reason)
  }
  const keys = async (peer: { epk: Uint8Array; n: Uint8Array }): Promise<void> => {
    if (!eph) throw new Error("no key")
    const controller = opts.role === "controller"
    const k = await deriveSessionKeys({
      privateKey: eph.privateKey,
      peerPublicKeyRaw: peer.epk,
      code: secret,
      initiatorPublicKeyRaw: controller ? eph.publicKeyRaw : peer.epk,
      responderPublicKeyRaw: controller ? peer.epk : eph.publicKeyRaw,
      initiatorNonce: controller ? nonce : peer.n,
      responderNonce: controller ? peer.n : nonce,
    })
    out = new GcmStream(controller ? k.c2s : k.s2c)
    inbound = new GcmStream(controller ? k.s2c : k.c2s)
    opts.onCheck(await checkCode(k.confirmResponder))
  }
  const consume = async (data: string | Uint8Array): Promise<void> => {
    if (typeof data !== "string") {
      if (!inbound) return fail("early data")
      opts.onFrame(JSON.parse(dec.decode(await inbound.open(data))) as Record<string, unknown>)
      return
    }
    const msg = JSON.parse(data) as { t?: string; c?: string; epk?: string; n?: string }
    if (opts.role === "host" && msg.t === "commit" && !commit && typeof msg.c === "string") {
      commit = b64uDecode(msg.c)
      eph = await generateEphemeral()
      opts.send(JSON.stringify({ t: "hi", epk: b64uEncode(eph.publicKeyRaw), n: b64uEncode(nonce) }))
    } else if (opts.role === "controller" && msg.t === "hi" && eph && !out) {
      const peer = { epk: b64uDecode(String(msg.epk)), n: b64uDecode(String(msg.n)) }
      opts.send(JSON.stringify({ t: "reveal", epk: b64uEncode(eph.publicKeyRaw), n: b64uEncode(nonce) }))
      await keys(peer)
    } else if (opts.role === "host" && msg.t === "reveal" && commit && !out) {
      const peer = { epk: b64uDecode(String(msg.epk)), n: b64uDecode(String(msg.n)) }
      if (!timingSafeEqual(await sha256(concatBytes(peer.epk, peer.n)), commit)) return fail("commitment mismatch")
      await keys(peer)
    } else fail("unexpected handshake message")
  }
  return {
    async start() {
      if (opts.role !== "controller") return
      eph = await generateEphemeral()
      const c = await sha256(concatBytes(eph.publicKeyRaw, nonce))
      opts.send(JSON.stringify({ t: "commit", c: b64uEncode(c) }))
    },
    onMessage(data) {
      chain = chain.then(() => (failed ? undefined : consume(data))).catch(() => fail("bad message"))
    },
    async send(frame) {
      if (!out || failed) return
      opts.send(await out.seal(enc.encode(JSON.stringify(frame))))
    },
  }
}

export type OfferResult =
  | { readonly ok: true; readonly id: string; readonly peer: PairRequest }
  | { readonly ok: false; readonly reason: "expired" | "denied" | "handshake" }

export function offerPairing(opts: {
  readonly server: string
  readonly code: string
  readonly ttlMs: number
  readonly rove: string
  readonly approve: (peer: PairRequest, check: string) => Promise<boolean>
  readonly onState?: (state: "registered" | "down", detail?: string) => void
  readonly home?: string
}): Promise<OfferResult> {
  const { promise, resolve } = Promise.withResolvers<OfferResult>()
  let taken = false
  let finished = false
  const room = startAgentRoom({
    server: opts.server,
    secret: pairingRoomSecret(opts.code),
    onState: opts.onState,
    onPeer: (peer) => {
      if (taken) {
        peer.close()
        return { onMessage: () => {}, onClose: () => {} }
      }
      taken = true
      let gone = false
      let asked = false
      const left = Promise.withResolvers<void>()
      const got = Promise.withResolvers<string>()
      const within = async <T>(p: Promise<T>, ms: number): Promise<T | null> => {
        let t: ReturnType<typeof setTimeout> | undefined
        try {
          return await Promise.race([p, new Promise<null>((r) => (t = setTimeout(() => r(null), ms)))])
        } finally {
          clearTimeout(t)
        }
      }
      let check = ""
      const channel = pairChannel({
        role: "host",
        code: opts.code,
        send: (data) => peer.send(data),
        onCheck: (value) => {
          check = value
        },
        onError: () => finish({ ok: false, reason: "handshake" }),
        onFrame: (frame) => {
          if (frame.t === "got") return got.resolve(String(frame.id))
          if (frame.t !== "req" || !check || asked) return
          asked = true
          const request = { name: cleanName(frame.name), rove: cleanName(frame.rove) }
          void opts.approve(request, check).then(async (yes) => {
            if (gone || finished) return finish({ ok: false, reason: "handshake" })
            if (!yes) {
              await channel.send({ t: "no" })
              // The CLI exits once the offer settles; the controller closing after it reads "no" is the receipt.
              await within(left.promise, 3_000)
              return finish({ ok: false, reason: "denied" })
            }
            // Approved in time: from here only the controller's receipt decides, not the code's expiry.
            clearTimeout(timer)
            const id = newPairingId()
            const secret = newPairingSecret()
            await channel.send({ t: "ok", id, secret, name: hostname(), rove: opts.rove })
            // Saved only once the controller confirms it holds the secret, so a drop leaves no grant behind.
            if ((await within(got.promise, 10_000)) !== id) return finish({ ok: false, reason: "handshake" })
            saveHostPairing(
              id,
              {
                secret,
                server: opts.server,
                peerName: request.name,
                peerRove: request.rove,
                createdAt: new Date().toISOString(),
              },
              opts.home ?? homeDir(),
            )
            finish({ ok: true, id, peer: request })
          })
        },
      })
      return {
        onMessage: (data) => channel.onMessage(data),
        onClose: () => {
          gone = true
          left.resolve()
          got.resolve("")
        },
      }
    },
  })
  const timer = setTimeout(() => finish({ ok: false, reason: "expired" }), opts.ttlMs)
  function finish(result: OfferResult): void {
    if (finished) return
    finished = true
    clearTimeout(timer)
    setTimeout(() => room.stop(), 1_000).unref?.()
    resolve(result)
  }
  return promise
}

export type JoinResult =
  | {
      readonly ok: true
      readonly id: string
      readonly secret: string
      readonly hostName: string
      readonly hostRove: string
    }
  | { readonly ok: false; readonly reason: "no-host" | "denied" | "handshake" | "timeout" }

export async function joinPairing(opts: {
  readonly server: string
  readonly code: string
  readonly rove: string
  readonly name?: string
  readonly connectTimeoutMs?: number
  readonly approvalTimeoutMs?: number
  readonly onCheck?: (check: string) => void
}): Promise<JoinResult> {
  const url = await clientUrl(opts.server, pairingRoomSecret(opts.code))
  const { promise, resolve } = Promise.withResolvers<JoinResult>()
  const sock = openSocket(url)
  let checked = false
  let timer = setTimeout(() => done({ ok: false, reason: "no-host" }), opts.connectTimeoutMs ?? 20_000)
  function done(result: JoinResult): void {
    clearTimeout(timer)
    resolve(result)
    sock.close(1000)
  }
  const channel = pairChannel({
    role: "controller",
    code: opts.code,
    send: (data) => {
      if (sock.readyState === WebSocket.OPEN) sock.send(data)
    },
    onCheck: (check) => {
      checked = true
      clearTimeout(timer)
      timer = setTimeout(() => done({ ok: false, reason: "timeout" }), opts.approvalTimeoutMs ?? 10 * 60_000)
      opts.onCheck?.(check)
      void channel.send({ t: "req", name: opts.name ?? hostname(), rove: opts.rove })
    },
    onFrame: (frame) => {
      if (frame.t === "no") return done({ ok: false, reason: "denied" })
      if (frame.t !== "ok") return
      const { id, secret } = frame
      if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id) || typeof secret !== "string" || secret.length < 32)
        return done({ ok: false, reason: "handshake" })
      const result: JoinResult = {
        ok: true,
        id,
        secret,
        hostName: cleanName(frame.name),
        hostRove: cleanName(frame.rove),
      }
      void channel.send({ t: "got", id }).then(() => done(result))
    },
    onError: () => done({ ok: false, reason: "handshake" }),
  })
  sock.on("open", () => void channel.start())
  sock.on("message", (data, binary) => channel.onMessage(wireMessage(data, binary)))
  sock.on("error", () => {})
  // Closed before a check code: no host, or one already busy with this code.
  sock.on("close", (code) =>
    done({ ok: false, reason: !checked || code === 4404 || code === 1011 ? "no-host" : "handshake" }),
  )
  return promise
}
