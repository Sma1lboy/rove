type Next = (at: number) => boolean
type Match = (at: number, next: Next) => boolean

interface Run {
  text: string
  readonly groups: (readonly [number, number] | undefined)[]
  steps: number
}

interface Atom {
  readonly match: Match
  readonly one?: (at: number) => number
}

const QUANTIFIER = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})(\??)/

function compile(pattern: RegExp, run: Run): Match {
  const { source } = pattern
  const flags = pattern.flags.replace(/[dgy]/g, "")
  const names = [...source.matchAll(/\\.|\[(?:\\.|[^\]\\])*\]|\((?!\?)|\(\?<([a-z]\w*)>/gi)]
    .filter(([whole]) => whole.startsWith("("))
    .map(([, name]) => name)
  let at = 0
  let opened = 0

  const single = (atom: string, back: boolean): Atom => {
    const test = new RegExp(`^(?:${atom})$`, flags)
    const known = new Map<string, boolean>()
    const one = (pos: number): number => {
      run.steps++
      const from = back ? pos - 1 : pos
      const code = pattern.unicode && !back ? run.text.codePointAt(pos) : undefined
      const char = code === undefined ? run.text[from] : String.fromCodePoint(code)
      if (char === undefined) return -1
      const good = known.get(char) ?? test.test(char)
      known.set(char, good)
      return good ? (back ? from : pos + char.length) : -1
    }
    return {
      one,
      match: (pos, next) => {
        const to = one(pos)
        return to >= 0 && next(to)
      },
    }
  }

  const edge = (good: (pos: number) => boolean): Atom => ({
    match: (pos, next) => {
      run.steps++
      return good(pos) && next(pos)
    },
  })

  const isWord = (pos: number) => /\w/.test(run.text[pos] ?? "")
  const isBreak = (pos: number) => /[\n\r\u2028\u2029]/.test(run.text[pos] ?? "")

  const repeated = (atom: Atom, least: number, most: number, lazy: boolean, inside: readonly number[]): Match => {
    const { one } = atom
    if (one && !lazy)
      return (pos, next) => {
        const ends = [pos]
        while (ends.length <= most) {
          const to = one(ends.at(-1) as number)
          if (to < 0) break
          ends.push(to)
        }
        for (let n = ends.length - 1; n >= least; n--) if (next(ends[n] as number)) return true
        return false
      }
    if (one)
      return (pos, next) => {
        let to = pos
        for (let n = 0; ; n++) {
          if (n >= least && next(to)) return true
          if (n === most) return false
          to = one(to)
          if (to < 0) return false
        }
      }
    const from = (n: number, pos: number, next: Next): boolean => {
      const more = () => {
        if (n >= most) return false
        for (const group of inside) run.groups[group] = undefined
        return atom.match(pos, (to) => (to === pos && n >= least ? false : from(n + 1, to, next)))
      }
      if (n < least) return more()
      return lazy ? next(pos) || more() : more() || next(pos)
    }
    return (pos, next) => from(0, pos, next)
  }

  const around = (inner: Match, wanted: boolean): Atom => ({
    match: (pos, next) => {
      const before = [...run.groups]
      const found = inner(pos, () => true)
      if (found !== wanted) return false
      if (wanted && next(pos)) return true
      run.groups.splice(0, run.groups.length, ...before)
      return !wanted && next(pos)
    },
  })

  const same = (group: number, back: boolean): Atom => ({
    match: (pos, next) => {
      const span = run.groups[group]
      if (!span) return next(pos)
      const own = run.text.slice(...span)
      run.steps += own.length + 1
      const from = back ? pos - own.length : pos
      const here = run.text.slice(Math.max(0, from), from + own.length)
      const equal = pattern.ignoreCase ? here.toLowerCase() === own.toLowerCase() : here === own
      return equal && next(back ? from : pos + own.length)
    },
  })

  const group = (back: boolean): Atom => {
    at++
    const rest = source.slice(at)
    const look = /^\?(<?)([=!])/.exec(rest)
    if (look) {
      at += look[0].length
      const inner = either(look[1] === "<")
      at++
      return around(inner, look[2] === "=")
    }
    if (rest.startsWith("?:")) {
      at += 2
      const inner = either(back)
      at++
      return { match: inner }
    }
    at += /^\?<\w+>/.exec(rest)?.[0].length ?? 0
    const own = ++opened
    const inner = either(back)
    at++
    return {
      match: (pos, next) =>
        inner(pos, (to) => {
          const was = run.groups[own]
          run.groups[own] = back ? [to, pos] : [pos, to]
          if (next(to)) return true
          run.groups[own] = was
          return false
        }),
    }
  }

  const escaped = (back: boolean): Atom => {
    const rest = source.slice(at)
    const [whole] = /^\\(?:x[\da-f]{2}|u\{[\da-f]+\}|u[\da-f]{4}|p\{[^}]*\}|k<\w+>|[1-9]\d*|c[a-z]|.)/i.exec(rest) ?? [
      "",
    ]
    at += whole.length
    if (whole === "\\b") return edge((pos) => isWord(pos - 1) !== isWord(pos))
    if (whole === "\\B") return edge((pos) => isWord(pos - 1) === isWord(pos))
    if (/^\\[1-9]/.test(whole)) return same(Number(whole.slice(1)), back)
    if (whole.startsWith("\\k<")) return same(names.indexOf(whole.slice(3, -1)) + 1, back)
    return single(whole, back)
  }

  const atomAt = (back: boolean): Atom => {
    const char = source[at] as string
    if (char === "(") return group(back)
    if (char === "\\") return escaped(back)
    if (char === "[") {
      const [whole] = /^\[(?:\\.|[^\]\\])*\]/.exec(source.slice(at)) ?? [""]
      at += whole.length
      return single(whole, back)
    }
    at++
    if (char === "^") return edge((pos) => pos === 0 || (pattern.multiline && isBreak(pos - 1)))
    if (char === "$") return edge((pos) => pos === run.text.length || (pattern.multiline && isBreak(pos)))
    return single(char === "{" || char === "}" || char === "]" || char === "/" ? `\\${char}` : char, back)
  }

  const row = (back: boolean): Match => {
    const parts: Match[] = []
    while (at < source.length && source[at] !== "|" && source[at] !== ")") {
      const first = opened
      const atom = atomAt(back)
      const count = QUANTIFIER.exec(source.slice(at))
      if (!count) {
        parts.push(atom.match)
        continue
      }
      at += count[0].length
      const [, sign, least = "", comma, most = "", lazy] = count
      const from = sign ? (sign === "+" ? 1 : 0) : Number(least)
      const to = sign
        ? sign === "?"
          ? 1
          : Number.POSITIVE_INFINITY
        : !comma
          ? from
          : most
            ? Number(most)
            : Number.POSITIVE_INFINITY
      const inside = Array.from({ length: opened - first }, (_, i) => first + 1 + i)
      parts.push(repeated(atom, from, to, lazy === "?", inside))
    }
    if (back) parts.reverse()
    return parts.reduceRight<Match>(
      (after, part) => (pos, next) => part(pos, (to) => after(to, next)),
      (pos, next) => next(pos),
    )
  }

  const either = (back: boolean): Match => {
    const ways = [row(back)]
    while (source[at] === "|") {
      at++
      ways.push(row(back))
    }
    return ways.length === 1 ? (ways[0] as Match) : (pos, next) => ways.some((way) => way(pos, next))
  }

  return either(false)
}

const compiled = new Map<string, { readonly run: Run; readonly match: Match }>()

function matcherOf(pattern: RegExp) {
  const key = String(pattern)
  const kept = compiled.get(key)
  if (kept) return kept
  const run: Run = { text: "", groups: [], steps: 0 }
  const made = { run, match: compile(pattern, run) }
  compiled.set(key, made)
  return made
}

export function regexSteps(pattern: RegExp, text: string, from = 0) {
  const { run, match } = matcherOf(pattern)
  Object.assign(run, { text, steps: 0 })
  let end = -1
  const last = pattern.sticky ? from : text.length
  for (let start = from; start <= last; start++) {
    run.groups.length = 0
    const ended = (to: number) => {
      end = to
      return true
    }
    if (match(start, ended)) return { steps: run.steps, index: start, end }
  }
  return { steps: run.steps, index: -1, end: -1 }
}

export function stepsOf(work: () => unknown): number {
  const { exec } = RegExp.prototype
  let steps = 0
  let counting = false
  RegExp.prototype.exec = function (this: RegExp, text: string) {
    if (counting) return exec.call(this, text)
    counting = true
    try {
      const from = this.global || this.sticky ? this.lastIndex : 0
      const own = regexSteps(this, String(text), from)
      steps += own.steps
      const found = exec.call(this, text)
      if ((found?.index ?? -1) !== own.index || (found && found.index + found[0].length !== own.end))
        throw new Error(`steps of ${this} were counted wrongly`)
      return found
    } finally {
      counting = false
    }
  }
  try {
    work()
  } finally {
    RegExp.prototype.exec = exec
  }
  return steps
}
