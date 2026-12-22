// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw ANSI escapes is the point
const CURSOR_DOWN_RE = /\x1b\[(\d*)[BE]/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching raw ANSI escapes is the point
const CURSOR_POSITION_RE = /\x1b\[[\d;]*[Hf]/g
const MAX_ROWS_PER_ESCAPE = 200

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping raw ANSI escapes is the point
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[PX^_][^\x1b]*\x1b\\|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[ -/]*[0-~]/g

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping raw control bytes is the point
const CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

export function stripTerminalControls(text: string): string {
  return text.replace(ANSI_RE, "").replace(CONTROL_RE, "")
}

function breakRowsOnCursorMotion(raw: string): string {
  return raw
    .replace(CURSOR_DOWN_RE, (_m, count: string) =>
      "\n".repeat(Math.min(MAX_ROWS_PER_ESCAPE, Math.max(1, Number.parseInt(count, 10) || 1))),
    )
    .replace(CURSOR_POSITION_RE, "\n")
}

export function terminalRows(raw: string, maxLineChars?: number): string[] {
  const plain = stripTerminalControls(breakRowsOnCursorMotion(raw)).replace(/\r+\n/g, "\n")
  return plain.split("\n").map((line) => {
    const overwritten = line.split("\r").pop() ?? ""
    return maxLineChars === undefined ? overwritten : overwritten.slice(0, maxLineChars)
  })
}
