import { randomInt } from "node:crypto"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { deriveRoutingToken, sha256Hex } from "@hsinsekai-nanami/core"
import { computerName } from "../computer-name.ts"
import { BridgeError, PAIR_CODE_LENGTH, pairRoom, str } from "../transport/protocol.ts"
import type { BridgeDeps } from "../transport/server-types.ts"
import { PAIRED_PREFIX as PHONE_PREFIX, presentedToken } from "./auth.ts"
import type { PairingGate, Where } from "./pairing-gate.ts"

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

const newPairCode = (): string =>
  Array.from({ length: PAIR_CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")

interface PairGrant {
  readonly server: string
  readonly code: string
  readonly name: string
}

export async function whereIs(relay: { server: string; code: string }): Promise<Where> {
  try {
    const room = await sha256Hex(await deriveRoutingToken(relay.code))
    const res = await fetch(`${relay.server}/peers?th=${room}`, { signal: AbortSignal.timeout(3000) })
    const { peers } = (await res.json()) as { peers?: Where[] }
    const [only, ...others] = peers ?? []
    return only && others.length === 0 ? only : {}
  } catch {
    // silent-catch-ok: a relay without /peers, or one that is slow, just leaves the address out
    return {}
  }
}

export async function answerClaim(
  req: Request,
  gate: PairingGate,
  grant: PairGrant,
  where?: () => Promise<Where>,
): Promise<Response> {
  if (req.method !== "POST" || new URL(req.url).pathname !== "/pair/claim") return new Response(null, { status: 404 })
  const raw: unknown = await req.json().catch(() => null)
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  if (typeof body.id !== "string" || !/^[0-9a-f]{32}$/.test(body.id)) return new Response(null, { status: 400 })
  const reply = gate.claim(
    body.id,
    {
      ...(typeof body.userAgent === "string" ? { userAgent: body.userAgent } : {}),
      ...(typeof body.name === "string" ? { name: body.name } : {}),
    },
    where,
  )
  const headers = { "Cache-Control": "no-store" }
  if (reply.state === "approved") return Response.json({ state: "approved", token: reply.token, ...grant }, { headers })
  return Response.json({ ...reply, name: grant.name }, { headers })
}

export interface PairCodeSession {
  readonly code: string
  readonly expiresAt: string
  stop(): void
}

export function openPairCode(opts: {
  gate: PairingGate
  grant: PairGrant
  windowMs: number
  now?: () => Date
}): PairCodeSession {
  const code = newPairCode()
  let agent: RelayAgent | null = null
  const stop = (): void => {
    clearTimeout(timer)
    agent?.stop()
    agent = null
    void server.stop(true)
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: 4096,
    async fetch(req) {
      const res = await answerClaim(req, opts.gate, opts.grant, () =>
        whereIs({ server: opts.grant.server, code: pairRoom(code) }),
      )
      if (res.headers.get("content-type")?.includes("json")) {
        const state = ((await res.clone().json()) as { state?: string }).state
        if (state === "approved") setTimeout(stop, 5000)
      }
      return res
    },
  })
  const timer = setTimeout(stop, opts.windowMs)
  agent = new RelayAgent({
    serverUrl: opts.grant.server,
    code: pairRoom(code),
    localPort: server.port ?? 0,
    deviceName: opts.grant.name,
    quiet: true,
  })
  agent.start()
  return { code, expiresAt: new Date((opts.now?.() ?? new Date()).getTime() + opts.windowMs).toISOString(), stop }
}

export async function pairHello(req: Request, deps: BridgeDeps, gate: PairingGate): Promise<Response> {
  const device = deps.deviceOf?.(presentedToken(req, deps.tokenInQuery === true))
  if (!device) return Response.json({ state: "unknown" }, { status: 401 })
  if (!gate.awaiting(device)) return Response.json({ state: "approved" })
  const info: unknown = await req.json().catch(() => null)
  const body = info && typeof info === "object" ? (info as Record<string, unknown>) : {}
  const reply = gate.hello(
    device,
    {
      ...(typeof body.userAgent === "string" ? { userAgent: body.userAgent } : {}),
      ...(typeof body.name === "string" ? { name: body.name } : {}),
    },
    deps.relayPeer,
  )
  return Response.json({ ...reply, computer: computerName() }, { headers: { "Cache-Control": "no-store" } })
}

export function pairingOp(
  deps: BridgeDeps,
  op: string,
  a: Readonly<Record<string, unknown>>,
  credential: string,
): unknown {
  const phone = credential.startsWith(PHONE_PREFIX)
  const holder = phone ? null : deps.relayHolder?.()
  // Its pushes reach its own clients, not ours: `pushed: false` keeps ours polling.
  if (holder && op === "pairing.pending")
    return holder(op, a).then((reply) => ({ ...(reply as object), pushed: false }))
  if (holder) return holder(op, a)
  if (op === "phone.pair") {
    if (!deps.pairPhone) throw new BridgeError("UNSUPPORTED", "this bridge cannot pair a phone")
    return deps.pairPhone()
  }
  if (op === "pairing.pending") return { pending: phone ? [] : (deps.pairingGate?.list() ?? []), pushed: true }
  if (phone) throw new BridgeError("FORBIDDEN", "a paired device cannot allow another one: answer at the computer")
  return { decided: deps.pairingGate?.decide(str(a, "id"), a.allow === true) ?? false }
}
