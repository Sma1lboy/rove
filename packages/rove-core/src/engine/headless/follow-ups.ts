export function followUps(busy: () => boolean, submit: (text: string) => void, interrupt: () => void) {
  const waiting: { id: string; text: string }[] = []
  const known = new Set<string>()
  const drain = () => {
    if (busy()) return
    const next = waiting.shift()
    if (next) submit(next.text)
  }
  return {
    drain,
    add(id: string, text: string) {
      if (known.has(id)) return
      known.add(id)
      waiting.push({ id, text })
      drain()
    },
    now(id: string) {
      const index = waiting.findIndex((item) => item.id === id)
      if (index < 0) return
      const [next] = waiting.splice(index, 1)
      if (next) waiting.unshift(next)
      interrupt()
    },
  }
}
