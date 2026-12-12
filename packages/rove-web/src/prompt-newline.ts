export type Edit = { readonly from: number; readonly to: number; readonly insert: string }

const ITEM = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/
const FENCE = /^\s*(```|~~~)/

export function insideFence(value: string, caret: number): boolean {
  const fences = value
    .slice(0, caret)
    .split("\n")
    .filter((line) => FENCE.test(line))
  return fences.length % 2 === 1
}

export function listNewline(value: string, from: number, to: number): Edit | null {
  if (from !== to || insideFence(value, from)) return null
  const start = value.lastIndexOf("\n", from - 1) + 1
  const end = value.indexOf("\n", from)
  const line = value.slice(start, end === -1 ? value.length : end)
  const item = ITEM.exec(line)
  if (!item || from - start < item[0].length) return null
  if (line.trim() === item[0].trim()) return { from: start, to: start + line.length, insert: "" }
  const [, indent, bullet, number, close, gap, box] = item
  const marker = number === undefined ? bullet : `${Number(number) + 1}${close}`
  return { from, to, insert: `\n${indent}${marker}${gap}${box ? "[ ] " : ""}` }
}
