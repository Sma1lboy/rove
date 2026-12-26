import { DirectSocket } from "./direct-socket.ts"

const CHANNEL = "rove"
const GATHER_MS = 500
const AFTER_FIRST_MS = 50
const GIVE_UP_MS = 3000

const NEAR_V4 =
  /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/
const NEAR_V6 = /^\[(?:::1|f[cd]|fe80)/i
const NEAR_NAME = /(?:^localhost|\.localhost|\.local|\.lan|\.home|\.home\.arpa|\.internal|\.ts\.net)$/i

export function alreadyNear(host: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return NEAR_V4.test(host)
  if (host.startsWith("[")) return NEAR_V6.test(host)
  return NEAR_NAME.test(host) || !host.includes(".")
}

export async function refusedByBrowser(): Promise<boolean> {
  for (const name of ["local-network-access", "local-network"])
    try {
      if ((await navigator.permissions.query({ name: name as PermissionName })).state === "denied") return true
    } catch {}
  return false
}

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms))

async function offer(pc: RTCPeerConnection): Promise<string> {
  const gathered = new Promise<void>((done) => {
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) window.setTimeout(done, AFTER_FIRST_MS)
      else done()
    }
  })
  await pc.setLocalDescription(await pc.createOffer())
  await Promise.race([gathered, wait(GATHER_MS)])
  return pc.localDescription?.sdp ?? ""
}

export async function findDirect(token: string): Promise<DirectSocket | null> {
  const pc = new RTCPeerConnection({ iceServers: [] })
  try {
    const dc = pc.createDataChannel(CHANNEL)
    const res = await fetch("/rtc", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ sdp: await offer(pc) }),
      signal: AbortSignal.timeout(GIVE_UP_MS * 2),
    })
    if (res.ok) {
      const { sdp } = (await res.json()) as { sdp: string }
      const socket = new DirectSocket(pc, dc)
      const opened = new Promise<boolean>((done) => {
        socket.onopen = () => done(true)
        socket.onclose = () => done(false)
      })
      await pc.setRemoteDescription({ type: "answer", sdp })
      if (await Promise.race([opened, wait(GIVE_UP_MS).then(() => false)])) return socket
    }
  } catch {}
  pc.close()
  return null
}
