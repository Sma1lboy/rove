const G = globalThis as any

// What dnd-kit reads of the window. elementFromPoint is in editing-dom.ts.
export function install() {
  Object.assign(G, { scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0 })
  Object.defineProperty(G, Symbol.toStringTag, { value: "Window", configurable: true })
}
