import { document } from "../dom/document.ts"

const G = globalThis as any

export function install() {
  Object.assign(G, { scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0 })
  Object.defineProperty(G, Symbol.toStringTag, { value: "Window", configurable: true })
  let last: any = null
  for (const type of ["mousedown", "mousemove", "mouseup"]) G.addEventListener(type, (e: any) => (last = e), true)
  ;(document as any).elementFromPoint = (x: number, y: number) =>
    last?.clientX === x && last.clientY === y ? last.target : null
}
