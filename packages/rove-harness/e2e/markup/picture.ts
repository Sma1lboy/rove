import type { Page } from "@playwright/test"

export interface Seen {
  readonly width: number
  readonly height: number
  readonly marked: number
}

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

export async function drawnCapture(page: Page): Promise<void> {
  await page.exposeFunction("__roveWindow", async () => (await page.screenshot()).toString("base64"))
  await page.addInitScript((lag) => {
    if (window !== window.top) return
    const devices = navigator.mediaDevices ?? {}
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: devices })
    devices.getDisplayMedia = async () => {
      const canvas = document.createElement("canvas")
      canvas.width = innerWidth
      canvas.height = innerHeight
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      const draw = async () => {
        const img = new Image()
        img.src = `data:image/png;base64,${await (window as unknown as { __roveWindow(): Promise<string> }).__roveWindow()}`
        await img.decode()
        if (lag > 0) await new Promise((later) => setTimeout(later, lag))
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      }
      await draw()
      const stream = canvas.captureStream(10)
      const again = async () => {
        if (stream.getTracks().every((track) => track.readyState === "ended")) return
        await draw().catch(() => {})
        setTimeout(again, 60)
      }
      void again()
      return stream
    }
  }, Number(process.env.ROVE_MARKUP_LAG ?? 0))
}
