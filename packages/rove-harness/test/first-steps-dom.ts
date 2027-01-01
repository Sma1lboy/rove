export const screen = { narrow: false }
for (const name of ["localStorage", "sessionStorage"]) {
  const values = new Map<string, string>()
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    },
  })
}
window.matchMedia = (query: string) =>
  ({
    matches: query.includes("reduced-motion") || (screen.narrow && query.includes("max-width")),
    addEventListener() {},
    removeEventListener() {},
  }) as never
Element.prototype.scrollIntoView = () => {}
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver })
Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } })
