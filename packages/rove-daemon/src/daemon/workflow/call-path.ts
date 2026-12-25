interface Segment {
  readonly branch: boolean
  readonly n: number
}

function segments(path: string): Segment[] {
  return [...path.matchAll(/\[(\d+)\]|(\d+)/g)].map((m) => ({
    branch: m[1] !== undefined,
    n: Number(m[1] ?? m[2]),
  }))
}

export function isAfter(path: string, other: string): boolean {
  const a = segments(path)
  const b = segments(other)
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as Segment
    const y = b[i] as Segment
    if (x.n !== y.n) return !(x.branch && y.branch) && x.n > y.n
  }
  return false
}
