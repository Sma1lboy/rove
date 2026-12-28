import { host } from "../globals/host.ts"

const G = globalThis as any
const waits = new Map<number, (hash: ArrayBuffer) => void>()
let seq = 0

export function install() {
  G.__digest = ([id, hash]: [number, string]) => {
    waits.get(id)?.((Uint8Array as any).fromBase64(hash).buffer)
    waits.delete(id)
  }
  G.crypto.subtle = {
    async digest(algorithm: any, data: any) {
      const name = String(algorithm?.name ?? algorithm).toUpperCase()
      if (!["SHA-1", "SHA-256", "SHA-384", "SHA-512"].includes(name))
        throw new G.DOMException(`unsupported digest ${name}`, "NotSupportedError")
      const bytes = ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data)
      const id = ++seq
      host("digest", `${id} ${name} ${(bytes as any).toBase64()}`)
      return new Promise<ArrayBuffer>((done) => waits.set(id, done))
    },
  }
}
