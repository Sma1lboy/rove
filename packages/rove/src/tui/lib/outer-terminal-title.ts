export const ROVE_TERMINAL_TITLE_SEQUENCE = "\x1b]0;rove\x07"

interface TerminalTitleOutput {
  readonly isTTY?: boolean
  write(chunk: string): unknown
}

export function publishRoveTerminalTitle(output: TerminalTitleOutput = process.stdout): boolean {
  if (!output.isTTY) return false
  output.write(ROVE_TERMINAL_TITLE_SEQUENCE)
  return true
}
