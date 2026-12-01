import type { CellPixelSize } from "./cell-pixel-size"

export interface TerminalGraphics {
  readonly cellPixelSize: CellPixelSize | null
  readonly writeKitty: ((data: Buffer) => void) | null
}

export function outerTerminalDrawsKittyPlaceholders(env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.TMUX || env.STY || env.ZELLIJ) return false
  return (
    env.TERM_PROGRAM === "ghostty" ||
    env.TERM === "xterm-ghostty" ||
    env.TERM === "xterm-kitty" ||
    !!env.GHOSTTY_RESOURCES_DIR ||
    !!env.KITTY_WINDOW_ID
  )
}

export function createTerminalGraphics(opts: {
  env: Readonly<Record<string, string | undefined>>
  stdoutIsTTY: boolean
  cellPixelSize: CellPixelSize | null
  write: (data: Buffer) => void
}): TerminalGraphics {
  const kitty = opts.stdoutIsTTY && outerTerminalDrawsKittyPlaceholders(opts.env)
  return { cellPixelSize: opts.cellPixelSize, writeKitty: kitty ? opts.write : null }
}

let current: TerminalGraphics | null = null

export function installTerminalGraphics(graphics: TerminalGraphics | null): void {
  current = graphics
}

export function terminalGraphics(): TerminalGraphics | null {
  return current
}

export function terminalDrawsKitty(): boolean {
  return current?.writeKitty != null
}
