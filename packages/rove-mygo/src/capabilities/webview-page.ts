import { S } from "../box/state.ts"
import { host } from "../globals/host.ts"

const G = globalThis as any
let made = 0

// A page in a system web view, which the app draws in this element's box.
const pages = new WeakMap<object, number>()

export const newPage = () => ++made

export function showIn(el: any, page: number) {
  pages.set(el, page)
}

export const ask = (op: string, id: number, more: object = {}) =>
  host(`web-${op}`, JSON.stringify({ id, origin: "", ...more }))

export const bridgeOrigin = () => G.location.origin as string

// S.native is how src/box asks for the kind of an element drawn by the app.
export function drawPages(pageOf: (el: any) => number | undefined) {
  S.native = (el: any) => {
    const page = pageOf(el) ?? pages.get(el)
    return page && `web:${page}`
  }
}
