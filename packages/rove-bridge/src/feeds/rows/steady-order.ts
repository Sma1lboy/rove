import type { TaskRow } from "../../transport/protocol.ts"

const STEP = 65_536
const SPARE = 256
const MAX = 2 ** 31 - 1

function longestRising(values: readonly (number | undefined)[]): number[] {
  const tails: number[] = []
  const previous: number[] = []
  const valueAt = (i: number | undefined): number => (i === undefined ? Number.POSITIVE_INFINITY : (values[i] ?? 0))
  values.forEach((value, i) => {
    if (value === undefined) return
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (valueAt(tails[middle]) < value) low = middle + 1
      else high = middle
    }
    previous[i] = tails[low - 1] ?? -1
    tails[low] = i
  })
  const picked: number[] = []
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i] ?? -1) picked.push(i)
  return picked
}

function spread(below: number | undefined, above: number | undefined, count: number) {
  const room = STEP * (count + 1)
  const from = below ?? Math.max(0, above === undefined ? Math.floor((MAX - room) / 2) : above - room)
  const to = above ?? Math.min(MAX, from + room)
  return { from, step: Math.floor((to - from) / (count + 1)) }
}

export function steadyNumbers(ids: readonly string[], before: ReadonlyMap<string, number>): Map<string, number> {
  const known = ids.map((id) => before.get(id))
  const out: (number | undefined)[] = ids.map(() => undefined)
  for (const i of longestRising(known)) out[i] = known[i]
  for (let i = 0; i < ids.length; i++) {
    if (out[i] !== undefined) continue
    let start = i
    let end = i
    const reach = (): void => {
      while (end < ids.length && out[end] === undefined) end++
    }
    reach()
    let place = spread(out[start - 1], out[end], end - start)
    for (let more = 1; place.step < (more === 1 ? 1 : SPARE) && (start > 0 || end < ids.length); more *= 2) {
      start = Math.max(0, start - more)
      end = Math.min(ids.length, end + more)
      reach()
      place = spread(out[start - 1], out[end], end - start)
    }
    for (let j = start; j < end; j++) out[j] = place.from + place.step * (j - start + 1)
    i = end - 1
  }
  return new Map(ids.map((id, i) => [id, out[i] ?? 0]))
}

export function steadyOrder(): (rows: readonly TaskRow[]) => TaskRow[] {
  let numbers: ReadonlyMap<string, number> = new Map()
  return (rows) => {
    const placed = rows.filter((row) => row.order !== undefined)
    placed.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    numbers = steadyNumbers(
      placed.map((row) => row.id),
      numbers,
    )
    return rows.map((row) => (row.order === undefined ? row : { ...row, order: numbers.get(row.id) }))
  }
}
