export interface ScreenSnapshot {
  cols: number
  rows: number
  cursor: { x: number; y: number }
  /** Visible rows as plain text, trailing spaces trimmed. */
  lines: string[]
}

/** Headless terminal mirroring one PTY's output, so the sidecar can read back what is on screen. */
export interface Screen {
  output(data: string): void
  resize(cols: number, rows: number): void
  dispose(): void
  snapshot(): Promise<ScreenSnapshot>
}

export function createScreen(opts: { cols: number; rows: number }): Screen
