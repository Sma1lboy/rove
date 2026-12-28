import { window } from "../dom/document.ts"
import { later, prepare } from "./flush.ts"
import { S, sizes } from "./state.ts"
const G = globalThis as any

function watch(el: any, by?: any) {
  let s = sizes.get(el)
  if (!s) {
    sizes.set(el, (s = { w: -1, h: -1, by: new Set() }))
    prepare()
    if (el.bx) S.ops.push(["ob", el.bx.id])
    later()
  }
  if (by) s.by.add(by)
}

S.watch = watch

G.ResizeObserver = class {
  got = new Set<any>()
  els = new Set<any>()
  constructor(public fn: any) {}
  observe(el: any) {
    this.els.add(el)
    watch(el, this)
    this.got.add(el)
    this.soon()
  }
  unobserve(el: any) {
    this.els.delete(el)
    sizes.get(el)?.by.delete(this)
  }
  disconnect() {
    for (const e of this.els) sizes.get(e)?.by.delete(this)
    this.els.clear()
    this.got.clear()
  }
  soon() {
    if (this.got.size)
      window.queueMicrotask(() => {
        const l = [...this.got].filter((e) => this.els.has(e) && e.isConnected)
        this.got.clear()
        if (l.length)
          this.fn(
            l.map((target: any) => {
              const r = target.getBoundingClientRect()
              return {
                target,
                contentRect: r,
                borderBoxSize: [{ inlineSize: r.width, blockSize: r.height }],
                contentBoxSize: [{ inlineSize: r.width, blockSize: r.height }],
              }
            }),
            this,
          )
      })
  }
}
