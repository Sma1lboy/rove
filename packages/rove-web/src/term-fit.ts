import { FitAddon, type ITerminalDimensions } from "@xterm/addon-fit"
import type { Terminal } from "@xterm/xterm"

type RenderDimensions = { readonly css: { readonly cell: { readonly width: number } } }

export class OverlayFitAddon extends FitAddon {
  constructor(private readonly term: Terminal) {
    super()
  }

  override proposeDimensions(): ITerminalDimensions | undefined {
    const dims = super.proposeDimensions()
    const el = this.term.element
    const host = el?.parentElement
    const cell = (this.term as unknown as { _core?: { _renderService?: { dimensions?: RenderDimensions } } })._core
      ?._renderService?.dimensions?.css.cell.width
    if (!dims || !el || !host || !cell) return dims
    const style = getComputedStyle(el)
    const width =
      Number.parseInt(getComputedStyle(host).width) -
      Number.parseInt(style.paddingLeft) -
      Number.parseInt(style.paddingRight)
    return { cols: Math.max(dims.cols, Math.floor(width / cell)), rows: dims.rows }
  }
}
