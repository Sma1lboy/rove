type Change = { kind: "del" | "add"; line: number; text: string }
const MAX_CELLS = 250_000
const MAX_ROWS = 300

const lines = (text: string) => (text === "" ? [] : text.replace(/\r\n/g, "\n").split("\n"))

export function fileChanges(before: string, after: string) {
  const old = lines(before)
  const next = lines(after)
  let start = 0
  while (start < old.length && old[start] === next[start]) start++
  let end = old.length
  let limit = next.length
  while (end > start && limit > start && old[end - 1] === next[limit - 1]) {
    end--
    limit--
  }
  const width = limit - start + 1
  const cells = width * (end - start + 1)
  if (cells > MAX_CELLS || Math.abs(end - limit) > MAX_ROWS) return null
  const lengths = new Uint16Array(cells)
  const index = (i: number, j: number) => (i - start) * width + j - start
  for (let i = end - 1; i >= start; i--) {
    for (let j = limit - 1; j >= start; j--) {
      const at = index(i, j)
      lengths[at] = old[i] === next[j] ? 1 + lengths[at + width + 1] : Math.max(lengths[at + width], lengths[at + 1])
    }
  }
  const changes: Change[] = []
  let i = start
  let j = start
  while (i < end || j < limit) {
    if (i < end && j < limit && old[i] === next[j]) {
      i++
      j++
    } else if (j === limit || (i < end && lengths[index(i + 1, j)] >= lengths[index(i, j + 1)])) {
      changes.push({ kind: "del", line: i + 1, text: old[i++] })
    } else {
      changes.push({ kind: "add", line: j + 1, text: next[j++] })
    }
    if (changes.length > MAX_ROWS) return null
  }
  return changes
}

function topics(text: string) {
  return new Set(
    Array.from(text.matchAll(/\[[^\[\]\r\n]*\]\((?:\.\/)?(memory\/[^\s/\\?#()]+\.md)\)/g), (match) => match[1]),
  )
}

export function droppedTopics(before: string, after: string): string[] {
  const kept = topics(after)
  return [...topics(before)].filter((path) => !kept.has(path))
}
