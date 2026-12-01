export type TerminalRgb = readonly [number, number, number]

export interface TerminalPresentationPalette {
  readonly foreground: `#${string}`
  readonly background: `#${string}`
}

export interface TerminalStyleRewrite {
  readonly matchBackground: TerminalRgb
  readonly foreground: TerminalRgb
  readonly background: TerminalRgb
}

export interface EngineTerminalPresentation {
  alternateScreenStyleRewrites(palette: TerminalPresentationPalette): readonly TerminalStyleRewrite[]
}
