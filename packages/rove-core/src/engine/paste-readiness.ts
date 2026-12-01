const BRACKETED_PASTE_ON = "\x1b[?2004h"
const BRACKETED_PASTE_OFF = "\x1b[?2004l"

export const PASTE_READY_TIMEOUT_MS = 15_000
export const PASTE_READY_POLL_MS = 100

export function bracketedPasteActive(output: string): boolean {
  const on = output.lastIndexOf(BRACKETED_PASTE_ON)
  if (on === -1) return false
  return on > output.lastIndexOf(BRACKETED_PASTE_OFF)
}

export function encodePaste(prompt: string, bracketed: boolean): string {
  return bracketed ? `\x1b[200~${prompt}\x1b[201~` : prompt
}
