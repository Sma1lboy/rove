import { RTCPeerConnection } from "werift"
import { joiner, pieces } from "../src/transport/direct/lines.ts"
import { DIRECT_CHANNEL } from "../src/transport/direct/peer.ts"

export async function offerOf() {
  const pc = new RTCPeerConnection({ iceServers: [], iceUseDefaultStunServer: false })
  const dc = pc.createDataChannel(DIRECT_CHANNEL)
  await pc.setLocalDescription(await pc.createOffer())
  if (pc.iceGatheringState !== "complete") await pc.iceGatheringStateChange.watch((s) => s === "complete", 3000)
  return { pc, dc, sdp: pc.localDescription?.sdp ?? "" }
}

export const postOffer = (url: string, sdp: string, headers: Record<string, string> = {}) =>
  fetch(`${url.replace("ws://", "http://")}rtc`, { method: "POST", headers, body: JSON.stringify({ sdp }) })

export async function goDirect(url: string, headers: Record<string, string>) {
  const { pc, dc, sdp } = await offerOf()
  const lines: string[] = []
  const closed = Promise.withResolvers<number>()
  const waiting = new Map<number, (frame: { ok: boolean; result?: { peer?: unknown } }) => void>()
  const join = joiner(1 << 30, (text) => {
    lines.push(text)
    const frame = JSON.parse(text)
    waiting.get(frame.id)?.(frame)
  })
  const opened = Promise.withResolvers<void>()
  dc.stateChanged.subscribe((s) => (s === "open" ? opened.resolve() : s === "closed" ? closed.resolve(0) : undefined))
  dc.onMessage.subscribe((raw) => {
    const text = String(raw)
    if (text.startsWith("x")) closed.resolve(Number(text.slice(1)))
    else if (text !== "!") join(text)
  })
  const res = await postOffer(url, sdp, headers)
  if (!res.ok) throw new Error(`${res.status}`)
  await pc.setRemoteDescription({ type: "answer", sdp: ((await res.json()) as { sdp: string }).sdp })
  await opened.promise
  let next = 0
  const call = (op: string, args: Record<string, unknown> = {}) => {
    const id = ++next
    const reply = Promise.withResolvers<{ ok: boolean; result?: { peer?: unknown } }>()
    waiting.set(id, reply.resolve)
    for (const piece of pieces(JSON.stringify({ id, op, args }))) dc.send(piece)
    return reply.promise
  }
  return { pc, dc, call, lines, closed: closed.promise }
}
