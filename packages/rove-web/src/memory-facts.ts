export type Fact = { start: number; end: number; prefix: string; body: string; suffix: string }
const key = (body: string) => body.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()
const plain = (text: string) => !!text && !/^[#+~\-]|^\d+[.)]\s|[\r\n\u2028\u2029<>|*\[\]\x60]|~~|__|\\$/.test(text)

export function memoryFacts(text: string) {
  const facts: Fact[] = []
  const counts = new Map<string, number>()
  const lines = text.split(/(?<=\n)/)
  let start = 0
  for (const [i, line] of lines.entries()) {
    const at = start
    start += line.length
    const match = /^([-*+][ \t]+)(\S.*)$/.exec(line.trimEnd())
    if (!match) continue
    const [, prefix, body] = match
    const suffix = line.slice(prefix.length + body.length)
    const id = key(body)
    counts.set(id, (counts.get(id) ?? 0) + 1)
    const next = lines[i + 1]
    if (next?.trim() && !/^(?:[-*+] |#{1,6} )/.test(next)) continue
    if (/^[-*+] {1,3}$/.test(prefix) && plain(body)) facts.push({ start: at, end: start, prefix, body, suffix })
  }
  // Fences, HTML, front matter and indentation can turn apparent bullets into literal or nested content.
  const complex = /^(?:[ \t]+\S|>|---\s*$|\+\+\+\s*$)|```|~~~|<|\r(?!\n)/m.test(text)
  const unique = complex ? [] : facts.filter((fact) => counts.get(key(fact.body)) === 1)
  return {
    unique,
    change(fact: Fact, replacement: string | null) {
      if (!unique.includes(fact)) return null
      if (replacement === null) return text.slice(0, fact.start) + text.slice(fact.end)
      const body = replacement.trim()
      if (
        /[\r\n]/.test(replacement) ||
        !plain(body) ||
        body === fact.body ||
        (key(body) !== key(fact.body) && counts.has(key(body)))
      )
        return null
      return text.slice(0, fact.start) + fact.prefix + body + fact.suffix + text.slice(fact.end)
    },
  }
}
