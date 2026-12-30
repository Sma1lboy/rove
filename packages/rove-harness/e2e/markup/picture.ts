import type { Page } from "@playwright/test"

export interface Seen {
  readonly width: number
  readonly height: number
  readonly marked: number
}

export const markColor = (page: Page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"))
    probe.className = "text-primary"
    const { color } = getComputedStyle(probe)
    probe.remove()
    return color
  })

export async function marksIn(page: Page, png: Buffer, color: string): Promise<Seen> {
  return page.evaluate(
    async ([data, want]) => {
      const img = new Image()
      img.src = `data:image/png;base64,${data}`
      await img.decode()
      const canvas = document.createElement("canvas")
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      ctx.fillStyle = want as string
      ctx.fillRect(0, 0, 1, 1)
      const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data
      ctx.drawImage(img, 0, 0)
      const { data: px } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      let marked = 0
      for (let i = 0; i < px.length; i += 4)
        if (Math.abs(px[i]! - r) + Math.abs(px[i + 1]! - g) + Math.abs(px[i + 2]! - b) < 40) marked++
      return { width: canvas.width, height: canvas.height, marked }
    },
    [png.toString("base64"), color] as const,
  )
}

export async function seamOf(page: Page, above: Buffer, below: Buffer) {
  return page.evaluate(
    async (pngs) => {
      const [a, b] = await Promise.all(
        pngs.map(async (data) => {
          const img = new Image()
          img.src = `data:image/png;base64,${data}`
          await img.decode()
          const canvas = document.createElement("canvas")
          canvas.width = img.naturalWidth
          canvas.height = img.naturalHeight
          const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
          ctx.drawImage(img, 0, 0)
          return { canvas, ctx, px: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
        }),
      )
      if (!a || !b || a.canvas.width !== b.canvas.width) return { widths: [a?.canvas.width, b?.canvas.width] }
      const [wide, most] = [a.canvas.width, Math.min(a.canvas.height, b.canvas.height)]
      let best = { lap: 0, off: Number.POSITIVE_INFINITY, box: [0, 0, 0, 0] }
      for (let lap = Math.min(100, most); lap <= most; lap++) {
        const box = [wide, lap, 0, 0]
        let off = 0
        for (let y = 0; y < lap && off < best.off; y++)
          for (let x = 0; x < wide; x++) {
            const [i, j] = [((a.canvas.height - lap + y) * wide + x) * 4, (y * wide + x) * 4]
            const d = Math.abs(a.px[i]! - b.px[j]!) + Math.abs(a.px[i + 1]! - b.px[j + 1]!) + Math.abs(a.px[i + 2]! - b.px[j + 2]!)
            if (d <= 24) continue
            off++
            box[0] = Math.min(box[0]!, x)
            box[1] = Math.min(box[1]!, y)
            box[2] = Math.max(box[2]!, x)
            box[3] = Math.max(box[3]!, y)
          }
        if (off < best.off) best = { lap, off, box }
      }
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = best.box
      const [w, h] = [Math.min(wide, x1 - x0 + 17), Math.min(96, y1 - y0 + 17)]
      const crop = document.createElement("canvas")
      crop.width = w
      crop.height = h * 2 + 4
      const ctx = crop.getContext("2d") as CanvasRenderingContext2D
      const [sx, sy] = [Math.max(0, x0 - 8), Math.max(0, y0 - 8)]
      ctx.drawImage(a.canvas, sx, a.canvas.height - best.lap + sy, w, h, 0, 0, w, h)
      ctx.drawImage(b.canvas, sx, sy, w, h, 0, h + 4, w, h)
      return { ...best, heights: [a.canvas.height, b.canvas.height], crop: crop.toDataURL("image/png") }
    },
    [above.toString("base64"), below.toString("base64")],
  )
}

export async function drawnCapture(page: Page): Promise<void> {
  await page.exposeFunction("__roveWindow", async () => (await page.screenshot()).toString("base64"))
  await page.addInitScript((lag) => {
    if (window !== window.top) {
      const moved = () => window.top?.postMessage("__roveMoved", "*")
      addEventListener("scroll", moved, true)
      new MutationObserver(moved).observe(document, { subtree: true, attributeFilter: ["style"] })
      return
    }
    let moves = 0
    addEventListener("message", ({ data }) => data === "__roveMoved" && moves++)
    const devices = navigator.mediaDevices ?? {}
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: devices })
    Reflect.set(window, "__roveAsked", 0)
    devices.getDisplayMedia = async () => {
      Reflect.set(window, "__roveAsked", Number(Reflect.get(window, "__roveAsked")) + 1)
      if (Reflect.get(window, "__roveRefuse")) throw new DOMException("refused", "NotAllowedError")
      const canvas = document.createElement("canvas")
      canvas.width = innerWidth
      canvas.height = innerHeight
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      const draw = async () => {
        const img = new Image()
        for (let tries = 0, was = -1; tries < 5 && was !== moves; tries++) {
          was = moves
          img.src = `data:image/png;base64,${await (window as unknown as { __roveWindow(): Promise<string> }).__roveWindow()}`
        }
        await img.decode()
        if (lag > 0) await new Promise((later) => setTimeout(later, lag))
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      }
      await draw()
      const stream = canvas.captureStream(10)
      Reflect.set(window, "__roveStream", stream)
      const again = async () => {
        if (stream.getTracks().every((track) => track.readyState === "ended")) return
        if (Reflect.get(window, "__roveStill")) ctx.drawImage(canvas, 0, 0)
        else await draw().catch(() => {})
        setTimeout(again, 60)
      }
      void again()
      return stream
    }
  }, Number(process.env.ROVE_MARKUP_LAG ?? 0))
}
