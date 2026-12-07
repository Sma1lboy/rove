import type { CellColor, RenderRow, RgbColor } from "@gespenst/core/headless"
import type { ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"

const hex = (c: RgbColor): string => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`

function color(source: CellColor | undefined, resolved: RgbColor | null): string | undefined {
  if (source?.mode === "palette") return `p${source.value}`
  if (source?.mode === "rgb") return hex(source.value)
  return source || !resolved ? undefined : hex(resolved)
}

export function ghosttyScreenRows(rows: readonly RenderRow[], cols: number): ScreenRow[] {
  return rows.map((row) => {
    const runs: ScreenRun[] = []
    let key = ""
    let at = 0
    const put = (text: string, style: string, run: Omit<ScreenRun, "text">) => {
      const last = runs.at(-1)
      if (last && style === key) runs[runs.length - 1] = { ...last, text: last.text + text }
      else runs.push({ text, ...run })
      key = style
    }
    const gap = (to: number) => {
      if (to > at) put(" ".repeat(to - at), "false|false|undefined|undefined", {})
      at = Math.max(at, to)
    }
    for (const cell of row.cells) {
      if (cell.width === "spacer-tail" || cell.width === "spacer-head") continue
      gap(cell.x)
      const fg = color(cell.foregroundSource, cell.foreground)
      const bg = color(cell.backgroundSource, cell.background)
      const { bold, faint } = cell.style
      put(cell.text || " ", `${bold}|${faint}|${fg}|${bg}`, {
        ...(bold ? { bold: true as const } : {}),
        ...(faint ? { dim: true as const } : {}),
        ...(fg ? { fg } : {}),
        ...(bg ? { bg } : {}),
      })
      at = cell.x + (cell.width === "wide" ? 2 : 1)
    }
    gap(cols)
    return runs
  })
}
