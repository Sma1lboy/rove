import { type Socket, createSocket } from "node:dgram"

const HEADERS = 28

export async function narrowNet(mtu: number) {
  const front = createSocket("udp4")
  await new Promise<void>((ready) => front.bind(0, ready))
  const lines = new Map<string, Socket>()
  const seen = { widest: 0, dropped: 0, packets: 0 }
  let to: { address: string; port: number } | null = null
  const fits = (packet: Buffer) => {
    seen.packets++
    seen.widest = Math.max(seen.widest, packet.length + HEADERS)
    if (packet.length + HEADERS <= mtu) return true
    seen.dropped++
    return false
  }
  front.on("message", (packet, from) => {
    if (!to || !fits(packet)) return
    const key = `${from.address}:${from.port}`
    let line = lines.get(key)
    if (!line) {
      line = createSocket("udp4")
      line.on("message", (back) => void (fits(back) && front.send(back, from.port, from.address)))
      lines.set(key, line)
    }
    line.send(packet, to.port, to.address)
  })
  return {
    seen,
    through(sdp: string): string {
      const lineOf = /^a=candidate:.* udp \d+ (\d+\.\d+\.\d+\.\d+) (\d+) typ host.*$/im.exec(sdp)
      if (!lineOf) throw new Error("the answer has no IPv4 address")
      to = { address: lineOf[1] as string, port: Number(lineOf[2]) }
      const mine = lineOf[0].replace(` ${lineOf[2]} typ`, ` ${front.address().port} typ`)
      return `${sdp.replace(/^a=candidate:.*\r?\n/gm, "").replace(/\r?\n$/, "")}\r\n${mine}\r\n`
    },
    close: () => {
      front.close()
      for (const line of lines.values()) line.close()
    },
  }
}
