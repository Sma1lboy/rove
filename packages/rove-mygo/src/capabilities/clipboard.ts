import { host } from "../globals/host.ts"

const G = globalThis as any
const readers = new Map<number, (text: string) => void>()
let asked = 0

export function install() {
  G.navigator.clipboard = {
    writeText: async (text: string) => host("clip", String(text)),
    readText: () =>
      new Promise((ok) => {
        readers.set(++asked, ok)
        host("paste", String(asked))
      }),
  }
  G.__pasted = ([id, text]: [number, string]) => {
    readers.get(id)?.(text)
    readers.delete(id)
  }
}
