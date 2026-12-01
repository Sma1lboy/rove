
const RESET = "\x1bc"

export function createCast({ cols, rows, now = () => performance.now() }) {
  const start = now()
  const events = []
  let size = `${cols}x${rows}`
  const at = () => Math.round(now() - start) / 1000

  return {
    output(data) {
      if (data) events.push([at(), "o", data])
    },
    resize(c, r) {
      const next = `${c}x${r}`
      if (next === size) return
      size = next
      events.push([at(), "r", next])
    },
    mark(label) {
      events.push([at(), "m", label])
    },
    respawn(c, r) {
      events.push([at(), "o", RESET])
      this.resize(c, r)
    },
    serialize() {
      const header = JSON.stringify({ version: 2, width: cols, height: rows })
      return `${[header, ...events.map((e) => JSON.stringify(e))].join("\n")}\n`
    },
  }
}
