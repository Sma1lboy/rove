import { document } from "../dom/document.ts"

const G = globalThis as any

export function install() {
  let last: any = null
  for (const type of ["mousedown", "mousemove", "mouseup"]) G.addEventListener(type, (e: any) => (last = e), true)
  ;(document as any).elementFromPoint = (x: number, y: number) =>
    last?.clientX === x && last.clientY === y ? last.target : null
}
