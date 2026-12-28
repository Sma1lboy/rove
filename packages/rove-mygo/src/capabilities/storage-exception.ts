const G = globalThis as any

G.DOMException ??= class extends Error {
  constructor(message = "", name = "Error") {
    super(message)
    this.name = name
  }
}
