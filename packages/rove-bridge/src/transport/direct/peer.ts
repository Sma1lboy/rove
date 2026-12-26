import type { RTCDataChannel, RTCPeerConnection } from "werift"
import { WEB_SUBPROTOCOL } from "../../auth/auth.ts"
import { OWNER_WAITING_MAX } from "../outgoing.ts"
import { lanFirst, withoutNames } from "./candidates.ts"
import { LINE_MAX, joiner, pieces } from "./lines.ts"

export const DIRECT_CHANNEL = "rove"
const GONE = 1001
const FLUSH_MS = 300

export interface Caller {
  readonly credential: string
  readonly token: string
  readonly origin: string | null
}

export interface DirectPeer {
  readonly credential: string
  close(code?: number): void
}

export interface PeerOptions {
  readonly ingress: number
  readonly caller: Caller
  readonly handshakeMs: number
  readonly lifeMs: number
  readonly onOpen: () => void
  readonly onGone: () => void
}

const settle = (run: () => unknown): void => {
  try {
    void Promise.resolve(run()).catch(() => {})
  } catch {}
}

function carry(dc: RTCDataChannel, opts: PeerOptions, end: (code: number) => void): (code: number) => void {
  const { origin, token } = opts.caller
  const inner = new WebSocket(`ws://127.0.0.1:${opts.ingress}/ws`, {
    protocols: [WEB_SUBPROTOCOL],
    headers: { Authorization: `Bearer ${token}`, ...(origin ? { Origin: origin, Host: new URL(origin).host } : {}) },
  } as unknown as string[])
  const early: string[] = []
  const tell = (text: string) => settle(() => dc.readyState === "open" && dc.send(text))
  const join = joiner(LINE_MAX, (text) => {
    if (inner.readyState === WebSocket.OPEN) inner.send(text)
    else if (early.length < 32) early.push(text)
    else end(GONE)
  })
  inner.onopen = () => {
    for (const text of early.splice(0)) inner.send(text)
  }
  inner.onmessage = ({ data }) => {
    if (dc.bufferedAmount > OWNER_WAITING_MAX) return end(GONE)
    for (const piece of pieces(String(data))) tell(piece)
  }
  inner.onclose = ({ code }) => end(code)
  dc.onMessage.subscribe((raw) => {
    if (typeof raw !== "string") return end(GONE)
    if (raw === "?") return tell("!")
    if (!join(raw)) end(GONE)
  })
  return (code) => {
    inner.onclose = null
    tell(`x${code}`)
    inner.close()
  }
}

export async function openPeer(
  offer: string,
  opts: PeerOptions,
): Promise<{ readonly answer: string; readonly peer: DirectPeer }> {
  const { RTCPeerConnection } = await import("werift")
  const pc: RTCPeerConnection = new RTCPeerConnection({ iceServers: [], iceUseDefaultStunServer: false })
  let gone = false
  let hangUp: ((code: number) => void) | null = null
  const close = (code = GONE): void => {
    if (gone) return
    gone = true
    clearTimeout(timer)
    hangUp?.(code)
    if (hangUp) setTimeout(() => settle(() => pc.close()), FLUSH_MS)
    else settle(() => pc.close())
    opts.onGone()
  }
  let timer = setTimeout(close, opts.handshakeMs)
  pc.onDataChannel.subscribe((dc) => {
    if (gone || hangUp || dc.label !== DIRECT_CHANNEL) return settle(() => dc.close())
    clearTimeout(timer)
    timer = setTimeout(close, opts.lifeMs)
    hangUp = carry(dc, opts, close)
    dc.stateChanged.subscribe((state) => state === "closed" && close())
    opts.onOpen()
  })
  pc.connectionStateChange.subscribe((state) => {
    if (state === "failed" || state === "closed" || state === "disconnected") close()
  })
  try {
    await pc.setRemoteDescription({ type: "offer", sdp: withoutNames(offer) })
    await pc.setLocalDescription(await pc.createAnswer())
    if (pc.iceGatheringState !== "complete")
      await pc.iceGatheringStateChange.watch((state) => state === "complete", 2000)
    const sdp = pc.localDescription?.sdp
    if (gone || !sdp) throw new Error("the connection closed before it was answered")
    return { answer: lanFirst(sdp), peer: { credential: opts.caller.credential, close } }
  } catch (err) {
    close()
    throw err
  }
}
