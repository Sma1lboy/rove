import { resolve } from "node:path"
import { chromium } from "playwright-core"
import { BUILD, WEB } from "../scripts/paths.ts"
import { launch, sleep } from "./app.ts"
import type { Report } from "./report.ts"

const FORMULAS = [
  "x^2 + y_i",
  "\\int_0^1 x\\,dx = \\frac{1}{2}",
  "\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}",
  "\\sqrt{a^2+b^2}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
  "\\mathbb{R} \\to \\mathcal{F}",
]
// The box engine does not lay out KaTeX's vertical lists yet, so superscripts,
// fractions, roots and matrix cells are missing. Lower it, never raise it.
const KNOWN_WRONG = 6
const SIZES = `[...document.querySelectorAll("#katex-check > div")].map((d) => {
  const r = d.querySelector(".katex-html").getBoundingClientRect()
  return [Math.round(r.width), Math.round(r.height)]
})`

export async function checkKatex(report: Report) {
  const katex = (await import(Bun.resolveSync("katex", resolve(WEB, "src")))).default
  const html = FORMULAS.map(
    (f) => `<div style="width:max-content">${katex.renderToString(f, { output: "html" })}</div>`,
  ).join("")
  const inject = `(() => {
    const box = document.createElement("div")
    box.id = "katex-check"
    box.style.cssText = "position:fixed;left:40px;top:40px;z-index:99999;background:#000;color:#fff;font-size:20px;padding:20px;display:flex;flex-direction:column;gap:12px"
    box.innerHTML = ${JSON.stringify(html)}
    document.body.appendChild(box)
    globalThis.__host?.("katex-fonts", "")
  })()`
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const file = Bun.file(resolve(BUILD, `js${new URL(request.url).pathname}`))
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 })
    },
  })
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const app = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(`http://127.0.0.1:${server.port}/chromium.html`)
    await sleep(1000)
    await page.evaluate(inject)
    await page.evaluate("document.fonts.ready")
    await sleep(500)
    await page.screenshot({ path: resolve(BUILD, "check-katex-chromium.png") })
    await app.ev(inject)
    await sleep(1500)
    await app.shot(resolve(BUILD, "check-katex.png"))
    const theirs = (await page.evaluate(SIZES)) as number[][]
    const ours = (await app.ev(SIZES)) as number[][]
    const size = `getComputedStyle(document.querySelector("#katex-check .katex")).fontSize`
    report.add(
      "katex: its style sheet applies and its fonts are registered",
      (await app.ev(size)) === (await page.evaluate(size)) && /KaTeX fonts: 20/.test(app.log()),
      String(await app.ev(size)),
    )
    const wrong = theirs.filter(([w, h], i) => Math.abs(ours[i]![0]! - w!) > 2 || Math.abs(ours[i]![1]! - h!) > 2)
    report.add(
      `katex: no more formulas with other sizes than Chromium's than are known (${wrong.length}, known ${KNOWN_WRONG})`,
      wrong.length <= KNOWN_WRONG,
      theirs.map(([w, h], i) => `${w}x${h}/${ours[i]!.join("x")}`).join(" "),
    )
  } catch (error) {
    report.add("katex", false, String(error))
  } finally {
    await app.close()
    await browser.close()
    server.stop(true)
  }
}
