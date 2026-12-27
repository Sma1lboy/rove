import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Text, matched } from "./measure.ts"
import type { Browser } from "./scenes.ts"

export interface Result {
  readonly name: string
  readonly scene: string
  readonly about: string
  readonly commit: string
  readonly variant: string
  readonly errors: readonly string[]
  readonly share?: number
  readonly web: readonly Text[]
  readonly native: readonly Text[]
}

const CHANNEL = 24

export async function compose(
  browser: Browser,
  web: Buffer,
  native: Buffer,
): Promise<{ pair: Buffer; diff: Buffer; share: number }> {
  const page = await browser.newPage()
  try {
    const made = await page.evaluate(
      async ([left, right, channel]) => {
        const load = async (png: string) => {
          const image = new Image()
          image.src = `data:image/png;base64,${png}`
          await image.decode()
          return image
        }
        const [a, b] = await Promise.all([load(left as string), load(right as string)])
        const [w, h] = [a.width, a.height]
        const canvas = (width: number, height: number) => {
          const el = document.createElement("canvas")
          el.width = width
          el.height = height
          return { el, ctx: el.getContext("2d")! }
        }
        const pixels = (image: HTMLImageElement) => {
          const { ctx } = canvas(w, h)
          ctx.drawImage(image, 0, 0, w, h)
          return ctx.getImageData(0, 0, w, h)
        }
        const [x, y] = [pixels(a), pixels(b)]
        const diff = canvas(w, h)
        const shown = diff.ctx.createImageData(w, h)
        let count = 0
        const [p, q, to] = [x.data, y.data, shown.data]
        for (let i = 0; i < p.length; i += 4) {
          const [r, g, b] = [i, i + 1, i + 2]
          const off =
            Math.abs(p[r]! - q[r]!) > (channel as number) ||
            Math.abs(p[g]! - q[g]!) > (channel as number) ||
            Math.abs(p[b]! - q[b]!) > (channel as number)
          const grey = 225 + (p[r]! + p[g]! + p[b]!) / 30
          if (off) count++
          to[r] = off ? 220 : grey
          to[g] = off ? 30 : grey
          to[b] = off ? 60 : grey
          to[i + 3] = 255
        }
        diff.ctx.putImageData(shown, 0, 0)
        const bar = 56
        const pair = canvas(w * 2 + 8, h + bar)
        pair.ctx.fillStyle = "#c8375a"
        pair.ctx.fillRect(0, 0, w * 2 + 8, h + bar)
        pair.ctx.fillStyle = "#ffffff"
        pair.ctx.font = "600 30px -apple-system"
        pair.ctx.fillText("原版 rove-web", 24, 39)
        pair.ctx.fillText(
          `原生 rove-native${b.width === w && b.height === h ? "" : ` (${b.width}×${b.height})`}`,
          w + 32,
          39,
        )
        pair.ctx.drawImage(a, 0, bar)
        pair.ctx.drawImage(b, w + 8, bar, w, h)
        const out = (el: HTMLCanvasElement) => el.toDataURL("image/png").split(",")[1]!
        return { pair: out(pair.el), diff: out(diff.el), share: count / (w * h) }
      },
      [web.toString("base64"), native.toString("base64"), CHANNEL] as const,
    )
    return { pair: Buffer.from(made.pair, "base64"), diff: Buffer.from(made.diff, "base64"), share: made.share }
  } finally {
    await page.close()
  }
}

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")
const box = ({ box: b }: Text) => [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 10) / 10).join(", ")

async function earlier(out: string): Promise<Result[]> {
  try {
    return JSON.parse(await readFile(join(out, "measure.json"), "utf8"))
  } catch {
    return []
  }
}

export async function writeReport(out: string, taken: readonly Result[], order: readonly string[]): Promise<void> {
  const names = new Set(taken.map((one) => one.name))
  const kept = (await earlier(out)).filter((one) => !names.has(one.name) && order.includes(one.name))
  const results = [...kept, ...taken].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
  await writeFile(join(out, "measure.json"), JSON.stringify(results, null, 1))
  const sections = results.map((one) => {
    const rows = matched(one.web, one.native).map(
      ({ web, native }) =>
        `<tr><td>${esc(web.text.slice(0, 60))}<td>${esc(web.key ?? "")}<td>${box(web)}<td>${box(native)}<td>${esc(web.font ?? "")}<td>${esc(web.color ?? "")}`,
    )
    return `<section id="${one.name}"><h2>${one.name}</h2><p>${esc(one.about)} · ${one.commit}${one.share === undefined ? "" : ` · ${(one.share * 100).toFixed(1)}% of pixels differ`}${one.errors.map((err) => `<br><b>${esc(err)}</b>`).join("")}</p>
<a href="pairs/${one.name}.png"><img loading="lazy" src="pairs/${one.name}.png" alt="${one.name}, web left, native right"></a>
<details><summary>Difference and measured text (${rows.length} strings on both sides)</summary><img loading="lazy" src="diffs/${one.name}.png" alt="differing pixels in red">
<table><tr><th>Text<th>Web part<th>Web x, y, w, h<th>Native x, y, w, h<th>Web font<th>Web color</tr>${rows.join("\n")}</table></details></section>`
  })
  const links = results.map((one) => `<a href="#${one.name}">${one.name}</a>`).join(" ")
  await writeFile(
    join(out, "index.html"),
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>rove-web and rove-native</title><style>
body{margin:0;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#1c1b19;background:#fff}nav{columns:4;margin:16px 0 32px}nav a{display:block}
img{width:100%;display:block}section{margin:0 0 48px}h1{font-size:20px}h2{font-size:16px;margin:0}table{border-collapse:collapse;font-size:12px;margin-top:12px}td,th{padding:3px 10px 3px 0;text-align:left;border-bottom:1px solid #ddd;font-variant-numeric:tabular-nums}
</style><h1>rove-web (left) and rove-native (right)</h1><nav>${links}</nav>${sections.join("\n")}</html>\n`,
  )
}
