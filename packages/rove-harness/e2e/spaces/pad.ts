import { readFileSync, writeFileSync } from "node:fs"

export const PAD = `<!doctype html><meta name="viewport" content="width=device-width">
<style>html,body{margin:0;height:100%;overflow:hidden;user-select:none;-webkit-user-select:none}canvas{display:block;touch-action:none}
#say{position:fixed;left:10px;top:8px;font:12px system-ui;opacity:.6}</style>
<canvas></canvas><div id="say"></div>
<script type="module">
const canvas = document.querySelector("canvas"), pen = canvas.getContext("2d"), say = document.querySelector("#say")
const born = String(Math.random()), typed = []
let strokes = [], now = null
await rove.ready
const at = "s/" + (rove.session?.id ?? "main") + "/el/"
const draw = () => {
  canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio
  pen.scale(devicePixelRatio, devicePixelRatio)
  pen.strokeStyle = rove.theme.colors.ink; pen.lineWidth = 2.5; pen.lineCap = pen.lineJoin = "round"
  for (const points of now ? [...strokes, now] : strokes) {
    pen.beginPath()
    for (const [x, y] of points) pen.lineTo(x, y)
    pen.stroke()
  }
  Object.assign(document.body.dataset, { strokes: strokes.length, session: rove.session?.id ?? "", born, typed: typed.join(" "), width: innerWidth, height: innerHeight })
  say.textContent = strokes.length + " strokes"
}
rove.data.on(at, (rows) => { strokes = rows.map(({ value }) => value); draw() })
rove.theme.on(draw)
addEventListener("resize", draw)
addEventListener("keydown", ({ key }) => { typed.push(key); draw() })
canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); now = [[e.offsetX, e.offsetY]] }
canvas.onpointermove = (e) => { if (!now) return; now.push([Math.round(e.offsetX), Math.round(e.offsetY)]); draw() }
canvas.onpointerup = () => { const done = now; now = null; strokes = [...strokes, done]; draw(); rove.data.set(at + Date.now(), done, { keep: true }) }
</script>`

export function placeSpace(manifest: string, ...places: ("sidebar" | "chat")[]): void {
  const text = readFileSync(manifest, "utf8").replace(/^placement = .*\n/m, "")
  const line = places.length > 0 ? `placement = ${JSON.stringify(places)}\n` : ""
  writeFileSync(manifest, text.replace('dir = "web"\n', `dir = "web"\n${line}`))
}
