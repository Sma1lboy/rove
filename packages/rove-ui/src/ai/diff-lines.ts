export type DiffRow =
  | { readonly kind: "same"; readonly old: number; readonly new: number; readonly text: string }
  | { readonly kind: "del"; readonly old: number; readonly text: string; readonly mark?: readonly [number, number] }
  | { readonly kind: "add"; readonly new: number; readonly text: string; readonly mark?: readonly [number, number] }
  | { readonly kind: "hunk"; readonly text: string }
export interface DiffChunk {
  readonly gap: boolean
  readonly rows: readonly DiffRow[]
}
export interface DiffPair {
  readonly left?: DiffRow
  readonly right?: DiffRow
}

const TABLE_LIMIT = 4_000_000
const MIN_FOLD = 3
const WORD = /"[^"\s]*"|'[^'\s]*'|`[^`\s]*`|\w+|\s+|[^\w\s]/gu
const words = (text: string): string[] => text.match(WORD) ?? []
const size = (parts: readonly string[]): number => parts.reduce((sum, part) => sum + part.length, 0)
const split = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"))

function runs(rows: readonly DiffRow[]): DiffRow[][] {
  const out: DiffRow[][] = []
  let was: boolean | undefined
  for (const row of rows) {
    const changed = row.kind === "add" || row.kind === "del"
    if (changed !== was || !changed) out.push([])
    out.at(-1)?.push(row)
    was = changed
  }
  return out
}

export function markPairs(rows: readonly DiffRow[]): DiffRow[] {
  return runs(rows).flatMap((run) => {
    const dels = run.filter((row) => row.kind === "del")
    const adds = run.filter((row) => row.kind === "add")
    if (!dels.length && !adds.length) return run
    if (dels.length !== adds.length) return [...dels, ...adds]
    const marked = dels.map((del, k) => {
      const add = adds[k]
      if (!add) return [del, add] as const
      const a = words(del.text)
      const b = words(add.text)
      const most = Math.min(a.length, b.length)
      let head = 0
      while (head < most && a[head] === b[head]) head++
      let tail = 0
      while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
      const from = size(a.slice(0, head))
      const same = from + size(a.slice(a.length - tail))
      if (same < Math.max(del.text.length, add.text.length) * 0.25) return [del, add] as const
      return [
        { ...del, mark: [from, del.text.length - same + from] as const },
        { ...add, mark: [from, add.text.length - same + from] as const },
      ] as const
    })
    return [...marked.map(([del]) => del), ...marked.flatMap(([, add]) => (add ? [add] : []))]
  })
}

export function diffLines(before: string, after: string): DiffRow[] {
  const a = split(before)
  const b = split(after)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const n = a.length - head - tail
  const m = b.length - head - tail
  const rows: DiffRow[] = []
  for (let i = 0; i < head; i++) rows.push({ kind: "same", old: i + 1, new: i + 1, text: a[i] ?? "" })
  const del = (i: number) => rows.push({ kind: "del", old: head + i + 1, text: a[head + i] ?? "" })
  const add = (j: number) => rows.push({ kind: "add", new: head + j + 1, text: b[head + j] ?? "" })
  let i = 0
  let j = 0
  if (n * m <= TABLE_LIMIT) {
    const w = m + 1
    const table = new Uint32Array((n + 1) * w)
    const at = (y: number, x: number) => table[y * w + x] ?? 0
    for (let y = n - 1; y >= 0; y--)
      for (let x = m - 1; x >= 0; x--)
        table[y * w + x] = a[head + y] === b[head + x] ? at(y + 1, x + 1) + 1 : Math.max(at(y + 1, x), at(y, x + 1))
    while (i < n && j < m) {
      if (a[head + i] === b[head + j]) {
        rows.push({ kind: "same", old: head + i + 1, new: head + j + 1, text: a[head + i] ?? "" })
        i++
        j++
      } else if (at(i + 1, j) >= at(i, j + 1)) del(i++)
      else add(j++)
    }
  }
  while (i < n) del(i++)
  while (j < m) add(j++)
  for (let k = 0; k < tail; k++)
    rows.push({ kind: "same", old: head + n + k + 1, new: head + m + k + 1, text: a[head + n + k] ?? "" })
  return markPairs(rows)
}

export function parsePatch(patch: string): { rows: DiffRow[]; filename: string | undefined } {
  const rows: DiffRow[] = []
  let filename: string | undefined
  let old = 0
  let now = 0
  let oldLeft = 0
  let newLeft = 0
  for (const line of split(patch)) {
    const hunk = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (hunk) {
      old = Number(hunk[1])
      now = Number(hunk[3])
      oldLeft = Number(hunk[2] ?? 1)
      newLeft = Number(hunk[4] ?? 1)
      rows.push({ kind: "hunk", text: line })
    } else if (oldLeft <= 0 && newLeft <= 0) {
      const name = line.match(/^(?:\+\+\+|---) (?:[ab]\/)?(.+)$/)?.[1]
      if (name && name !== "/dev/null" && (line.startsWith("+++") || !filename)) filename = name.trim()
    } else if (line.startsWith("+")) {
      rows.push({ kind: "add", new: now++, text: line.slice(1) })
      newLeft--
    } else if (line.startsWith("-")) {
      rows.push({ kind: "del", old: old++, text: line.slice(1) })
      oldLeft--
    } else if (!line.startsWith("\\")) {
      rows.push({ kind: "same", old: old++, new: now++, text: line.slice(1) })
      oldLeft--
      newLeft--
    }
  }
  return { rows: markPairs(rows), filename }
}

export function diffStat(rows: readonly DiffRow[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const row of rows) {
    if (row.kind === "add") added++
    else if (row.kind === "del") removed++
  }
  return { added, removed }
}

export function foldSame(rows: readonly DiffRow[], context: number): DiffChunk[] {
  const out: DiffChunk[] = []
  const show = (more: readonly DiffRow[]) => {
    if (!more.length) return
    const last = out.at(-1)
    if (last && !last.gap && more[0]?.kind !== "hunk")
      out[out.length - 1] = { gap: false, rows: [...last.rows, ...more] }
    else out.push({ gap: false, rows: more })
  }
  let i = 0
  while (i < rows.length) {
    let end = i
    while (end < rows.length && rows[end]?.kind === "same") end++
    if (end === i) {
      show([rows[i] as DiffRow])
      i++
      continue
    }
    const run = rows.slice(i, end)
    const before = i === 0 || rows[i - 1]?.kind === "hunk" ? 0 : context
    const after = end === rows.length || rows[end]?.kind === "hunk" ? 0 : context
    if (run.length - before - after < MIN_FOLD) show(run)
    else {
      show(run.slice(0, before))
      out.push({ gap: true, rows: run.slice(before, run.length - after) })
      show(run.slice(run.length - after))
    }
    i = end
  }
  return out
}

export function splitPairs(rows: readonly DiffRow[]): DiffPair[] {
  return runs(rows).flatMap((run): DiffPair[] => {
    const dels = run.filter((row) => row.kind === "del")
    const adds = run.filter((row) => row.kind === "add")
    if (!dels.length && !adds.length) return run.map((row) => ({ left: row, right: row }))
    return Array.from({ length: Math.max(dels.length, adds.length) }, (_, k) => ({ left: dels[k], right: adds[k] }))
  })
}
