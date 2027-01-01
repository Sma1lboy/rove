import { hooks } from "./hooks.ts"

export class Ctx {
  fillStyle: any = "#000"
  globalAlpha = 1
  m = [1, 1, 0, 0]
  path: number[][] = []
  out: [string, number, number[]][] = []
  sent = true
  constructor(public canvas: any) {}
  reset() {
    this.out = []
    this.m = [1, 1, 0, 0]
    this.path = []
  }
  setTransform(a: any, _b?: any, _c?: any, d?: any, e?: any, f?: any) {
    this.m = [a, d, e, f]
  }
  resetTransform() {
    this.m = [1, 1, 0, 0]
  }
  scale(x: number, y: number) {
    this.m = [this.m[0]! * x, this.m[1]! * y, this.m[2]!, this.m[3]!]
  }
  translate(x: number, y: number) {
    this.m = [this.m[0]!, this.m[1]!, this.m[2]! + x * this.m[0]!, this.m[3]! + y * this.m[1]!]
  }
  clearRect(x: number, y: number, w: number, h: number) {
    const r = this.at(x, y, w, h)
    if (r[0]! <= 0 && r[1]! <= 0 && r[2]! >= this.canvas.width - 1 && r[3]! >= this.canvas.height - 1) this.out = []
    this.dirty()
  }
  at(x: number, y: number, w: number, h: number) {
    const [a, d, e, f] = this.m as any
    return [x * a + e, y * d + f, w * a, h * d]
  }
  beginPath() {
    this.path = []
  }
  rect(x: number, y: number, w: number, h: number) {
    this.path.push(this.at(x, y, w, h))
  }
  closePath() {}
  save() {}
  restore() {}
  moveTo() {}
  lineTo() {}
  arc() {}
  stroke() {}
  clip() {}
  fillText() {}
  drawImage() {}
  strokeRect() {}
  setLineDash() {}
  measureText() {
    return { width: 0 }
  }
  getImageData(_x: any, _y: any, w: number, h: number) {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
  }
  putImageData() {}
  createLinearGradient() {
    return { addColorStop() {} }
  }
  fill() {
    this.put(this.path)
  }
  fillRect(x: number, y: number, w: number, h: number) {
    this.put([this.at(x, y, w, h)])
  }
  put(l: number[][]) {
    const p = this.out.at(-1),
      c = String(this.fillStyle),
      into =
        p && p[0] === c && p[1] === this.globalAlpha
          ? p[2]
          : (this.out.push([c, this.globalAlpha, []]), this.out.at(-1)![2])
    for (const r of l) into.push(...r)
    this.dirty()
  }
  dirty() {
    if (this.sent) {
      this.sent = false
      hooks.attr(this.canvas, "canvas")
    }
  }
}
