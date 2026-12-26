const ESC = "\x1b"
const BRACKETED_PASTE = new RegExp(`${ESC}\\[\\?(?:\\d+;)*2004(?:;\\d+)*[hl]`, "g")

export const PASTE_READY_TIMEOUT_MS = 15_000
export const PASTE_READY_POLL_MS = 100

export function bracketedPasteActive(output: string): boolean {
  return output.match(BRACKETED_PASTE)?.at(-1)?.endsWith("h") === true
}

export function encodePaste(prompt: string, bracketed: boolean): string {
  return bracketed ? `\x1b[200~${prompt}\x1b[201~` : prompt
}

export function pastedLineCount(text: string): number {
  return text.replace(/\r\n?/g, "\n").split("\n").length
}
