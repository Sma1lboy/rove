import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { admit } from "../../auth/admit.ts"
import { presentedToken } from "../../auth/auth.ts"
import { LOCAL_CREDENTIAL } from "../../auth/local-access.ts"
import type { BridgeDeps } from "../server-types.ts"
import { type Caller, type DirectPeer, openPeer } from "./peer.ts"

const OFFER_MAX = 16 * 1024
const NO_STORE = { "Cache-Control": "no-store" }

export interface DirectLimits {
  readonly peers: number
  readonly perDevice: number
  readonly handshakeMs: number
  readonly lifeMs: number
}
const LIMITS: DirectLimits = { peers: 32, perDevice: 8, handshakeMs: 10_000, lifeMs: 60 * 60_000 }

export class DirectHub {
  private readonly peers = new Set<DirectPeer>()
  private opening = 0
  private inner: Promise<number> | null = null

  constructor(
    private readonly opts: {
      readonly enabled: () => boolean
      readonly ingress: () => number | Promise<number>
      readonly log: (line: string) => void
      readonly limits?: Partial<DirectLimits>
    },
  ) {}

  enabled(): boolean {
    return this.opts.enabled()
  }

  get size(): number {
    return this.peers.size
  }

  closeAll(): void {
    for (const peer of [...this.peers]) peer.close()
  }

  async answer(offer: string, caller: Caller): Promise<string | null> {
    const limits = { ...LIMITS, ...this.opts.limits }
    const mine = [...this.peers].filter((peer) => peer.credential === caller.credential)
    if (mine.length >= limits.perDevice) mine[0]?.close()
    if (this.peers.size + this.opening >= limits.peers) return null
    this.opening++
    try {
      this.inner ??= Promise.resolve(this.opts.ingress())
      let gone = false
      const opened = await openPeer(offer, {
        ingress: await this.inner,
        caller,
        handshakeMs: limits.handshakeMs,
        lifeMs: limits.lifeMs,
        onOpen: () => this.opts.log(`[rove-bridge] ${new Date().toISOString()} device ${caller.credential} is direct`),
        onGone: () => {
          gone = true
          if (peer) this.peers.delete(peer)
        },
      })
      const peer: DirectPeer | undefined = opened.peer
      if (!gone) this.peers.add(peer)
      if (!this.enabled()) peer.close()
      return opened.answer
    } finally {
      this.opening--
    }
  }
}

async function bodyOf(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > OFFER_MAX) return null
  const text = await req.text()
  return text.length > OFFER_MAX ? null : text
}

function offerIn(text: string): string | null {
  try {
    const raw = JSON.parse(text) as { sdp?: unknown } | null
    const sdp = typeof raw?.sdp === "string" ? raw.sdp : ""
    const dataOnly = /^m=application /m.test(sdp) && !/^m=(?!application )/m.test(sdp)
    return dataOnly && /^a=fingerprint:sha-/m.test(sdp) ? sdp : null
  } catch {
    return null
  }
}

export async function directOffer(
  req: Request,
  at: { readonly local: boolean; readonly from: string; readonly log: (line: string) => void },
  deps: BridgeDeps,
): Promise<Response> {
  const who = admit(req, { ...at, local: false }, deps)
  if (who instanceof Response) return who
  const token = presentedToken(req)
  if (!deps.direct?.enabled() || !token || who.credential === LOCAL_CREDENTIAL)
    return new Response("off\n", { status: 404, headers: NO_STORE })
  const text = await bodyOf(req)
  const offer = text === null ? null : offerIn(text)
  if (offer === null) return new Response("bad offer\n", { status: 400, headers: NO_STORE })
  try {
    const sdp = await deps.direct.answer(offer, {
      credential: who.credential,
      token,
      origin: req.headers.get("origin"),
    })
    if (sdp === null) return new Response("busy\n", { status: 503, headers: NO_STORE })
    return Response.json({ sdp }, { headers: NO_STORE })
  } catch (err) {
    at.log(`[rove-bridge] a direct connection could not start: ${errorMessage(err)}`)
    return new Response("bad offer\n", { status: 400, headers: NO_STORE })
  }
}

export function directIngressDeps(deps: BridgeDeps): BridgeDeps {
  const { access: _checkedAtTheOffer, login: _domainOnly, direct: _noChains, ...rest } = deps
  return {
    ...rest,
    directIngress: true,
    ...(deps.signIn ? { signIn: { ...deps.signIn, opens: () => false } } : {}),
  }
}
