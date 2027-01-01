import { host } from "./host.ts"
const G = globalThis as any

const store = (from: Record<string, string> = {}, said?: (k: string, v?: string) => void) => {
  const m = new Map(Object.entries(from))
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: any) => {
      v = String(v)
      if (m.get(k) === v) return
      m.set(k, v)
      said?.(k, v)
    },
    removeItem: (k: string) => {
      if (m.delete(k)) said?.(k)
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    clear: () => {
      for (const k of m.keys()) said?.(k)
      m.clear()
    },
    get length() {
      return m.size
    },
  }
}

G.localStorage = store(G.__store, (k, v) => host("store", JSON.stringify(v === undefined ? [k] : [k, v])))

G.sessionStorage = store()
