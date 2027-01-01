export class Attrs {
  a: string[] = NONE
  private i(k: string) {
    const a = this.a
    for (let i = 0; i < a.length; i += 2) if (a[i] === k) return i
    return -1
  }
  get(k: string) {
    const i = this.i(k)
    return i < 0 ? undefined : this.a[i + 1]
  }
  has(k: string) {
    return this.i(k) >= 0
  }
  set(k: string, v: string) {
    const i = this.i(k)
    if (i >= 0) this.a[i + 1] = v
    else this.a = [...this.a, k, v]
  }
  delete(k: string) {
    const i = this.i(k)
    if (i < 0) return false
    this.a = this.a.filter((_, j) => j !== i && j !== i + 1)
    return true
  }
  *keys() {
    for (let i = 0; i < this.a.length; i += 2) yield this.a[i]!
  }
  *[Symbol.iterator](): Generator<[string, string]> {
    for (let i = 0; i < this.a.length; i += 2) yield [this.a[i]!, this.a[i + 1]!]
  }
}

const NONE: string[] = []

const sets = new Map<string, Set<string>>()

export const classes = (s: string) => {
  let x = sets.get(s)
  if (!x) sets.set(s, (x = new Set(s.split(/\s+/).filter(Boolean))))
  return x
}

export const EMPTY = new Set<string>()
