export interface Spec {
  name: string
  duration: number
  delay: number
  easing: string
  count: number
  direction: string
  fill: string
}

const split = (v: string, by: RegExp): string[] => {
  const out: string[] = []
  let depth = 0,
    cur = ""
  for (const c of v) {
    if (c === "(") depth++
    else if (c === ")") depth--
    if (!depth && by.test(c)) {
      if (cur.trim()) out.push(cur.trim())
      cur = ""
    } else cur += c
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

export const ms = (v: string) => Number.parseFloat(v) * (v.endsWith("ms") ? 1 : 1000)

export function settles([properties, durations, , delays]: readonly string[] = []): number {
  const moves = /^(all|transform|translate|scale|rotate|width|height|left|top|right|bottom|inset-inline-start)$/
  const d = durations?.split(", ") ?? [],
    wait = delays?.split(", ") ?? []
  const names = properties?.split(", ") ?? []
  if (!names.some((p, i) => moves.test(p) && ms(d[i]!) > 0)) return 0
  return Math.max(...names.map((_, i) => ms(d[i]!) + Math.max(ms(wait[i]!), 0)))
}

export function changes() {
  const seen = new WeakMap<object, string>()
  return (key: object, value: string) => {
    const was = seen.get(key)
    seen.set(key, value)
    return was !== undefined && was !== value
  }
}

export function animations(shorthand: string, longhand: Partial<Record<keyof Spec, string>> = {}): Spec[] {
  return split(shorthand, /,/).flatMap((one) => {
    const s: Spec = {
      name: "",
      duration: 0,
      delay: 0,
      easing: "ease",
      count: 1,
      direction: "normal",
      fill: "none",
    }
    let times = 0
    for (const word of split(one, /\s/)) {
      if (/^-?[\d.]+m?s$/.test(word)) s[times++ ? "delay" : "duration"] = ms(word)
      else if (/^(linear|ease|ease-in|ease-out|ease-in-out|cubic-bezier\(.*\)|steps\(.*\))$/.test(word)) s.easing = word
      else if (word === "infinite") s.count = -1
      else if (/^[\d.]+$/.test(word)) s.count = +word
      else if (/^(reverse|alternate|alternate-reverse|normal)$/.test(word)) s.direction = word
      else if (/^(forwards|backwards|both)$/.test(word)) s.fill = word
      else if (!/^(running|paused)$/.test(word)) s.name = word
    }
    if (longhand.duration) s.duration = ms(longhand.duration)
    if (longhand.delay) s.delay = ms(longhand.delay)
    if (longhand.fill) s.fill = longhand.fill
    if (longhand.easing) s.easing = longhand.easing
    if (longhand.direction) s.direction = longhand.direction
    if (longhand.count) s.count = longhand.count === "infinite" ? -1 : +longhand.count
    return s.name && s.name !== "none" ? [s] : []
  })
}
