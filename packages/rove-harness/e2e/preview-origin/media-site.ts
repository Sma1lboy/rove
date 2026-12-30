import { readFileSync } from "node:fs"
import { type AddressInfo, createServer } from "node:net"
import { join } from "node:path"

const MB = 1024 * 1024

function quietSound(seconds: number): Buffer {
  const rate = 48_000
  const file = Buffer.alloc(44 + seconds * rate * 2)
  file.write("RIFF", 0)
  file.writeUInt32LE(file.length - 8, 4)
  file.write("WAVEfmt ", 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(rate, 24)
  file.writeUInt32LE(rate * 2, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write("data", 36)
  file.writeUInt32LE(file.length - 44, 40)
  return file
}

function paddedVideo(): Buffer {
  const empty = Buffer.alloc(2 * MB)
  empty[0] = 0xec
  empty.writeUInt32BE(0x10000000 + empty.length - 5, 1)
  return Buffer.concat([readFileSync(join(import.meta.dirname, "../fixtures/clip.webm")), empty])
}

const FILES: Record<string, { type: string; bytes: Buffer }> = {
  "/clip.webm": { type: "video/webm", bytes: paddedVideo() },
  "/sound.wav": { type: "audio/wav", bytes: quietSound(300) },
  "/": {
    type: "text/html",
    bytes: Buffer.from(
      '<!doctype html><video src="clip.webm" controls muted playsinline preload="none"></video><audio src="sound.wav" controls muted preload="none"></audio>',
    ),
  },
}

export async function mediaSite(http: "1.0" | "1.1") {
  const server = createServer((socket) => {
    socket.on("error", () => {})
    socket.once("data", (data) => {
      const head = String(data)
      const file = FILES[/^GET (\S+)/.exec(head)?.[1] ?? ""]
      if (!file) return void socket.end(`HTTP/${http} 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)
      const range = /^range: bytes=(\d+)-(\d*)\r$/im.exec(head)
      const from = Number(range?.[1] ?? 0)
      const end = range?.[2] ? Math.min(file.bytes.length, Number(range[2]) + 1) : file.bytes.length
      const said = [
        `HTTP/${http} ${range ? "206 Partial Content" : "200 OK"}`,
        `Content-Type: ${file.type}`,
        `Content-Length: ${end - from}`,
        "Accept-Ranges: bytes",
        "Connection: close",
        ...(range ? [`Content-Range: bytes ${from}-${end - 1}/${file.bytes.length}`] : []),
      ]
      socket.write(`${said.join("\r\n")}\r\n\r\n`)
      socket.end(file.bytes.subarray(from, end))
    })
  })
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  return { port: (server.address() as AddressInfo).port, stop: () => server.close() }
}
