import type { IBufferCell, ITheme, Terminal } from "@xterm/xterm"

type Rgb = string

export function paletteColor(index: number, theme: ITheme): Rgb {
  const ansi = [
    theme.black,
    theme.red,
    theme.green,
    theme.yellow,
    theme.blue,
    theme.magenta,
    theme.cyan,
    theme.white,
    theme.brightBlack,
    theme.brightRed,
    theme.brightGreen,
    theme.brightYellow,
    theme.brightBlue,
    theme.brightMagenta,
    theme.brightCyan,
    theme.brightWhite,
  ]
  if (index < 16) return ansi[index] ?? "#ffffff"
  const themed = theme.extendedAnsi?.[index - 16]
  if (themed) return themed
  if (index >= 232) {
    const v = 8 + (index - 232) * 10
    return `rgb(${v},${v},${v})`
  }
  const n = index - 16
  const level = (c: number) => (c === 0 ? 0 : 55 + c * 40)
  return `rgb(${level(Math.floor(n / 36))},${level(Math.floor(n / 6) % 6)},${level(n % 6)})`
}

type CellLike = Pick<
  IBufferCell,
  "isBold" | "isDim" | "isInverse" | "isFgDefault" | "isBgDefault" | "isFgRGB" | "isBgRGB" | "getFgColor" | "getBgColor"
>

export function cellColors(cell: CellLike, theme: ITheme): { readonly fg: Rgb; readonly bg: Rgb } {
  const defaultFg = theme.foreground ?? "#ffffff"
  const defaultBg = theme.background ?? "#000000"
  let fg = defaultFg
  if (!cell.isFgDefault()) {
    const value = cell.getFgColor()
    fg = cell.isFgRGB()
      ? `#${value.toString(16).padStart(6, "0")}`
      : paletteColor(cell.isBold() && value < 8 ? value + 8 : value, theme)
  }
  let bg = defaultBg
  if (!cell.isBgDefault()) {
    const value = cell.getBgColor()
    bg = cell.isBgRGB() ? `#${value.toString(16).padStart(6, "0")}` : paletteColor(value, theme)
  }
  return cell.isInverse() ? { fg: bg, bg: fg } : { fg, bg }
}

export interface EdgeStrips {
  show(offsetPx: number, rowPx: number): void
  refresh(): void
  hide(): void
  transition(css: string): void
  dispose(): void
}

interface Strip {
  readonly side: "top" | "bottom"
  canvas: HTMLCanvasElement | null
  key: string
}

export function createEdgeStrips(term: Terminal): EdgeStrips {
  const top: Strip = { side: "top", canvas: null, key: "" }
  const bottom: Strip = { side: "bottom", canvas: null, key: "" }
  let active: Strip | null = null
  let rowHeight = 0

  function draw(strip: Strip, rowPx: number) {
    const host = term.element?.querySelector<HTMLElement>(".xterm-screen")
    if (!host || term.cols <= 0) return
    if (!strip.canvas) {
      strip.canvas = document.createElement("canvas")
      strip.canvas.style.cssText = "position:absolute;left:0;pointer-events:none;display:none"
    }
    const ctx = strip.canvas.getContext("2d")
    if (!ctx) return
    if (strip.canvas.parentElement !== host) host.appendChild(strip.canvas)
    const dpr = window.devicePixelRatio || 1
    const width = host.clientWidth
    const pxW = Math.round(width * dpr)
    const pxH = Math.round(rowPx * dpr)
    if (strip.canvas.width !== pxW || strip.canvas.height !== pxH) {
      strip.canvas.width = pxW
      strip.canvas.height = pxH
      strip.key = ""
    }
    strip.canvas.style.width = `${width}px`
    strip.canvas.style.height = `${rowPx}px`
    strip.canvas.style.top = strip.side === "top" ? `${-rowPx}px` : `${rowPx * term.rows}px`
    const buffer = term.buffer.active
    const line = buffer.getLine(strip.side === "top" ? buffer.viewportY - 1 : buffer.viewportY + term.rows)
    const theme = term.options.theme ?? {}
    const key = `${line?.translateToString(false) ?? ""}|${width}|${rowPx}|${dpr}|${theme.background}|${theme.foreground}`
    if (key === strip.key) return
    strip.key = key
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = theme.background ?? "#000000"
    ctx.fillRect(0, 0, width, rowPx)
    if (!line) return
    const cellW = width / term.cols
    const family = term.options.fontFamily ?? "monospace"
    const size = term.options.fontSize ?? 15
    ctx.textBaseline = "middle"
    const cell = buffer.getNullCell()
    let font = ""
    for (let x = 0; x < term.cols; x++) {
      line.getCell(x, cell)
      const cw = cell.getWidth()
      if (cw === 0) continue
      const { fg, bg } = cellColors(cell, theme)
      if (!cell.isBgDefault() || cell.isInverse()) {
        ctx.fillStyle = bg
        ctx.fillRect(x * cellW, 0, cellW * cw, rowPx)
      }
      const chars = cell.getChars()
      if (chars === "" || chars === " " || cell.isInvisible()) continue
      const face = `${cell.isItalic() ? "italic " : ""}${cell.isBold() ? "bold " : ""}${size}px ${family}`
      if (face !== font) ctx.font = font = face
      ctx.globalAlpha = cell.isDim() ? 0.5 : 1
      ctx.fillStyle = fg
      ctx.fillText(chars, x * cellW, rowPx / 2 + 0.5)
      ctx.globalAlpha = 1
    }
  }

  const clip = (strip: Strip, canvas: HTMLCanvasElement, revealedPx: number, rowPx: number) => {
    const hidden = Math.max(0, rowPx - revealedPx)
    canvas.style.clipPath = strip.side === "top" ? `inset(${hidden}px 0 0 0)` : `inset(0 0 ${hidden}px 0)`
    canvas.style.display = ""
  }

  return {
    show(offsetPx, rowPx) {
      if (offsetPx !== 0) active = offsetPx > 0 ? top : bottom
      if (!active) return
      const idle = active === top ? bottom : top
      if (idle.canvas) idle.canvas.style.display = "none"
      rowHeight = rowPx
      if (offsetPx !== 0) draw(active, rowPx)
      if (active.canvas) clip(active, active.canvas, Math.abs(offsetPx), rowPx)
    },
    refresh() {
      if (active?.canvas && active.canvas.style.display !== "none") draw(active, rowHeight)
    },
    hide() {
      active = null
      if (top.canvas) top.canvas.style.display = "none"
      if (bottom.canvas) bottom.canvas.style.display = "none"
    },
    transition(css) {
      for (const strip of [top, bottom]) if (strip.canvas) strip.canvas.style.transition = css
    },
    dispose() {
      top.canvas?.remove()
      bottom.canvas?.remove()
    },
  }
}
