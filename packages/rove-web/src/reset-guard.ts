const resetting = new Set<string>()

export const RESET_GRACE_MS = 2000

export function beginReset(stream: string): void {
  resetting.add(stream)
}

export function endReset(stream: string, graceMs: number = RESET_GRACE_MS): void {
  setTimeout(() => resetting.delete(stream), graceMs)
}

export const exitIsReset = (stream: string): boolean => resetting.has(stream)
