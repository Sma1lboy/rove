import { rgba } from "../css/colour.ts"
import { Ctx } from "../dom/canvas.ts"

// rove-web turns a theme colour into numbers by painting one pixel and reading it
// back, for the colours of a Mermaid diagram. There are no pixels here.
export function install() {
  const read = Ctx.prototype.getImageData
  Ctx.prototype.getImageData = function (this: Ctx, x: number, y: number, w: number, h: number) {
    const image = read.call(this, x, y, w, h)
    const colour = this.canvas.width === 1 && this.canvas.height === 1 ? rgba(String(this.fillStyle), "#000") : null
    if (colour) image.data.set(colour.map((part) => Math.round(part * 255)))
    return image
  }
}
