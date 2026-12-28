import { onHostEvent } from "../host/events.ts"

const G = globalThis as any

export function install() {
  const location = G.location
  const copy = (state: any) => (state === undefined || state === null ? null : G.structuredClone(state))
  const entries = [{ state: null as any, url: location.href }]
  let at = 0

  const show = (url: string) => {
    const { pathname, searchParams, hash } = new G.URL(url)
    Object.assign(location, { pathname, searchParams, hash })
  }
  const write = (state: any, url: any) => {
    const next = url === undefined || url === null || url === "" ? location.href : new G.URL(url, location.href).href
    entries[at] = { state: copy(state), url: next }
    show(next)
  }
  const go = (by = 0) => {
    G.setTimeout(() => {
      const to = at + by
      if (!by || !entries[to]) return
      const { href, hash } = location
      at = to
      show(entries[at]!.url)
      G.dispatchEvent(new G.PopStateEvent("popstate", { state: copy(entries[at]!.state) }))
      if (location.hash !== hash && location.href.split("#")[0] === href.split("#")[0])
        G.dispatchEvent(new G.Event("hashchange"))
    })
  }

  G.history = {
    scrollRestoration: "auto",
    get length() {
      return entries.length
    },
    get state() {
      return entries[at]!.state
    },
    pushState(state: any, _: string, url?: any) {
      entries.length = at + 1
      entries.push(entries[at]!)
      at++
      write(state, url)
    },
    replaceState: (state: any, _: string, url?: any) => write(state, url),
    back: () => go(-1),
    forward: () => go(1),
    go,
  }
  onHostEvent("travel", (x) => go(x.by))
}
