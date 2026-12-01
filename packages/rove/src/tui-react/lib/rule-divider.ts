export function dividerRule(terminalWidth: number): string {
  return "─".repeat(Math.max(1, terminalWidth))
}
