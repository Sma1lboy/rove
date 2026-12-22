import type { ScreenRow } from "../../types/screen-chat.ts"
import { RULE, grey, inked, textOf } from "../adapters/claude-code-local/screen-chat-menu.ts"

const BOXES: Readonly<Record<string, { readonly mark: string; readonly ruled: boolean }>> = {
  claude: { mark: "❯", ruled: true },
  antigravity: { mark: ">", ruled: true },
  codex: { mark: "›", ruled: false },
}
const MAX_ROWS = 12

export const hasEngineInput = (protocol: string | undefined): boolean => protocol !== undefined && protocol in BOXES

const hasInk = (row: ScreenRow, mark: string): boolean =>
  !inked(row)
    .filter((run) => run.text.trim() !== mark)
    .every(grey)

export function engineInputTyped(protocol: string | undefined, screen: readonly ScreenRow[]): boolean {
  const box = protocol ? BOXES[protocol] : undefined
  if (!box) return false
  const lines = screen.map((row) => textOf(row).trimEnd())
  const starts = (line: string | undefined) => line === box.mark || line?.startsWith(`${box.mark} `) === true
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []))
  const at = box.ruled ? (rules.at(-2) ?? -2) + 1 : lines.map(starts).lastIndexOf(true)
  if (at < 0 || !starts(lines[at])) return false
  const blank = lines.indexOf("", at)
  const end = box.ruled ? (rules.at(-1) as number) : blank < 0 ? lines.length : blank
  return screen.slice(at, end).some((row) => hasInk(row, box.mark))
}

export function engineInputRows(protocol: string | undefined, screen: readonly ScreenRow[]): number {
  const box = protocol ? BOXES[protocol] : undefined
  if (!box) return 0
  const lines = screen.map((row) => textOf(row).trimEnd())
  if (lines.at(-1) === "") return 0
  const rules = lines.flatMap((line, i) => (RULE.test(line) ? [i] : []))
  const at = box.ruled
    ? rules.length >= 2 && rules.at(-1) === (rules.at(-2) as number) + 2
      ? (rules.at(-2) as number) + 1
      : -1
    : lines.map((line) => line === box.mark || line.startsWith(`${box.mark} `)).lastIndexOf(true)
  if (at < 0 || !lines[at]?.startsWith(box.mark)) return 0
  if (hasInk(screen[at] as ScreenRow, box.mark)) return 0
  const top = box.ruled || lines[at - 1] === "" ? at - 1 : at
  const count = lines.length - top
  return top > 0 && count <= MAX_ROWS ? count : 0
}
