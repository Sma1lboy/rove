const G = globalThis as any
const STORE = "responses"

const answer = (request: any) =>
  new Promise<any>((done, fail) => {
    request.onsuccess = () => done(request.result)
    request.onerror = () => fail(request.error)
  })

let opening: Promise<any> | undefined
const database = () =>
  (opening ??= new Promise((done, fail) => {
    const request = G.indexedDB.open("rove-mygo-caches", 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => done(request.result)
    request.onerror = () => fail(request.error)
  }))

const store = async (mode = "readonly") => (await database()).transaction(STORE, mode).objectStore(STORE)
const urlOf = (x: any) => new G.URL(x.url ?? x, G.location.href).href
const all = (name: string) => G.IDBKeyRange.bound([name], [name, []])

const cache = (name: string) => ({
  async match(request: any) {
    const kept = await answer((await store()).get([name, urlOf(request)]))
    return kept && new G.Response(kept.body, { status: kept.status, headers: kept.headers })
  },
  async put(request: any, response: any) {
    const headers: Record<string, string> = {}
    response.headers.forEach((v: string, k: string) => (headers[k] = v))
    const body = new Uint8Array(await response.arrayBuffer())
    await answer((await store("readwrite")).put({ status: response.status, headers, body }, [name, urlOf(request)]))
  },
  async keys() {
    const keys = await answer((await store()).getAllKeys(all(name)))
    return keys.map((key: string[]) => ({ url: key[1] }))
  },
  async delete(request: any) {
    const key = [name, urlOf(request)]
    const found = (await answer((await store()).getKey(key))) !== undefined
    if (found) await answer((await store("readwrite")).delete(key))
    return found
  },
})

export function install() {
  G.caches = {
    open: async (name: string) => cache(name),
    async delete(name: string) {
      await answer((await store("readwrite")).delete(all(name)))
      return true
    },
  }
}
