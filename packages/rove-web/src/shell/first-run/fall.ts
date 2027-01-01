const FALL_MS = 900
const GRID = 11
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

async function dotsOf(cell: HTMLElement): Promise<{ x: number; y: number; color: string }[]> {
  const svg = cell.querySelector("svg")
  const ink = getComputedStyle(cell).color
  const grid = (on: (col: number, row: number) => string | null) => {
    const out: { x: number; y: number; color: string }[] = []
    for (let row = 0; row < GRID; row++)
      for (let col = 0; col < GRID; col++) {
        const color = on(col, row)
        if (color) out.push({ x: (col + 0.5) / GRID, y: (row + 0.5) / GRID, color })
      }
    return out
  }
  if (!svg) return grid((col, row) => ((col + row) % 2 ? ink : null))
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg")
  copy.setAttribute("width", "44")
  copy.setAttribute("height", "44")
  copy.style.color = ink
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  await image.decode().catch(() => {})
  const canvas = document.createElement("canvas")
  canvas.width = GRID
  canvas.height = GRID
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx || !image.width) return grid((col, row) => ((col + row) % 2 ? ink : null))
  ctx.drawImage(image, 0, 0, GRID, GRID)
  const data = ctx.getImageData(0, 0, GRID, GRID).data
  return grid((col, row) => {
    const i = (row * GRID + col) * 4
    return (data[i + 3] ?? 0) > 90 ? `rgb(${data[i]},${data[i + 1]},${data[i + 2]})` : null
  })
}

export async function fall(cell: HTMLElement): Promise<void> {
  const plate = document.querySelector<HTMLElement>("[data-plate=rings]")
  if (!plate || still()) return
  const from = (cell.querySelector("svg,img") ?? cell).getBoundingClientRect()
  const to = plate.getBoundingClientRect()
  const dots = await dotsOf(cell)
  const layer = document.createElement("canvas")
  const dpr = window.devicePixelRatio || 1
  const left = Math.min(from.left, to.left)
  const top = to.top
  const width = Math.max(from.right, to.right) - left
  const height = from.bottom - top
  layer.width = width * dpr
  layer.height = height * dpr
  layer.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;pointer-events:none;z-index:30`
  document.body.append(layer)
  const ctx = layer.getContext("2d")
  if (!ctx) return layer.remove()
  ctx.scale(dpr, dpr)
  const cx = to.left + to.width / 2 - left
  const cy = to.top + to.height / 2 - top
  const reach = to.width * 0.13
  const flights = dots.map((dot, i) => {
    const angle = (i * 2.399963) % (Math.PI * 2)
    const far = reach * Math.sqrt(((i * 7919) % 97) / 97)
    return {
      color: dot.color,
      x0: from.left - left + dot.x * from.width,
      y0: from.top - top + dot.y * from.height,
      x1: Math.round((cx + Math.cos(angle) * far) / 3) * 3,
      y1: Math.round((cy + Math.sin(angle) * far) / 3) * 3,
      wait: (1 - dot.y) * 0.32 + (((i * 31) % 17) / 17) * 0.12,
    }
  })
  const start = performance.now()
  const frame = (now: number) => {
    const t = (now - start) / FALL_MS
    ctx.clearRect(0, 0, width, height)
    for (const f of flights) {
      const x = Math.min(1, Math.max(0, (t - f.wait) / 0.56))
      const e = x * x * (3 - 2 * x)
      ctx.globalAlpha = x >= 1 ? Math.max(0, 1 - (t - f.wait - 0.56) / 0.2) : 1
      ctx.fillStyle = f.color
      ctx.fillRect(
        Math.round(f.x0 + (f.x1 - f.x0) * e),
        Math.round(f.y0 + (f.y1 - f.y0) * e - Math.sin(e * Math.PI) * 10),
        2,
        2,
      )
    }
    if (t < 1.25) requestAnimationFrame(frame)
    else layer.remove()
  }
  requestAnimationFrame(frame)
}
