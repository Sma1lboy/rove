import type { Drawing } from "./desk.ts"

const LOOKS = 12
const LOOK_MS = 40

const isApple = () => navigator.vendor.startsWith("Apple")

let upsideDown: Promise<boolean> | null = null

export async function shadeAt(scale: number): Promise<number> {
  if (!isApple()) return 0
  upsideDown ??= (async () => {
    const box =
      '<div xmlns="http://www.w3.org/1999/xhtml" style="margin:10px;width:10px;height:10px;background:#f00;box-shadow:0 8px 0 #000"></div>'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><foreignObject width="30" height="30">${box}</foreignObject></svg>`
    const drawn = await pixelsOf({ svg, width: 30, height: 30, gaps: [] }, "#fff", 1)
    return (drawn.getContext("2d")?.getImageData(15, 5, 1, 1).data[0] ?? 255) < 128
  })().catch(() => false)
  return (await upsideDown) ? scale : 0
}

export async function pixelsOf({ svg, width, height }: Drawing, paper: string, scale: number) {
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const pen = canvas.getContext("2d", { willReadFrequently: true })
  if (!pen) throw new Error("no canvas")
  const draw = () => {
    pen.fillStyle = paper
    pen.fillRect(0, 0, canvas.width, canvas.height)
    pen.drawImage(img, 0, 0, Math.ceil(width) * scale, Math.ceil(height) * scale)
    return pen.getImageData(0, 0, canvas.width, canvas.height).data
  }
  let last = draw()
  if (!isApple() || (!svg.includes("url(&#34;data:") && !svg.includes('src="data:'))) return canvas
  for (let looks = 0, still = 0; looks < LOOKS && still < 2; looks++) {
    await new Promise((next) => setTimeout(next, LOOK_MS))
    const now = draw()
    still = now.every((n, i) => n === last[i]) ? still + 1 : 0
    last = now
  }
  return canvas
}
