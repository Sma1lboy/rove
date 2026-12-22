import type { Terminal } from "@xterm/headless"
import type { ScreenRow, ScreenRun } from "../../types/screen-chat.ts"

const hex = (color: number): string => `#${color.toString(16).padStart(6, "0")}`

export function screenRows(term: Pick<Terminal, "buffer" | "cols" | "rows">): ScreenRow[] {
  const buffer = term.buffer.active
  const cell = buffer.getNullCell()
  const rows: ScreenRun[][] = []
  for (let y = 0; y < term.rows; y++) {
    const line = buffer.getLine(buffer.baseY + y)
    const runs: ScreenRun[] = []
    let key = ""
    for (let x = 0; line && x < term.cols; x++) {
      line.getCell(x, cell)
      if (cell.getWidth() === 0) continue
      const fg = cell.isFgDefault() ? undefined : cell.isFgRGB() ? hex(cell.getFgColor()) : `p${cell.getFgColor()}`
      const bg = cell.isBgDefault() ? undefined : cell.isBgRGB() ? hex(cell.getBgColor()) : `p${cell.getBgColor()}`
      const style = `${cell.isBold()}|${cell.isDim()}|${fg}|${bg}`
      const last = runs.at(-1)
      const text = cell.getChars() || " "
      if (last && style === key) runs[runs.length - 1] = { ...last, text: last.text + text }
      else
        runs.push({
          text,
          ...(cell.isBold() ? { bold: true as const } : {}),
          ...(cell.isDim() ? { dim: true as const } : {}),
          ...(fg ? { fg } : {}),
          ...(bg ? { bg } : {}),
        })
      key = style
    }
    rows.push(runs)
  }
  return rows
}
