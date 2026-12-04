import { execFileSync, spawn } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { chromium } from "@playwright/test"
import { freePort } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const OUT = join(REPO, "docs/assets/demo-landing.gif")
const HIDE =
  "#sky,.sky-glass{display:none!important} .hero-l,body>header,body>nav,body>footer,body>section:not(.hero),main>section:not(.hero){visibility:hidden!important} .hero-r{padding:36px 40px 72px!important;background:#FAF8F5!important;box-sizing:content-box!important} body{background:#FAF8F5!important}"

type Seen = { __scenes: string[] }
const frames = await mkdtemp(join(tmpdir(), "rove-landing-demo-"))
const port = await freePort()
const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
  cwd: join(REPO, "packages/rove-landing"),
  stdio: "ignore",
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, colorScheme: "light" })
  await page.addInitScript(() => {
    const seen = window as unknown as Seen
    seen.__scenes = []
    document.addEventListener("rove:scene", (e) => seen.__scenes.push((e as CustomEvent).detail))
  })
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" })
  await page.addStyleTag({ content: HIDE })
  const stage = page.locator(".hero-r")
  await page.locator('#scenes button[data-scene="dispatch"]').click()
  const scenes = await page.locator("#scenes button").count()
  await page.evaluate(() => {
    ;(window as unknown as Seen).__scenes = []
  })
  const began = Date.now()
  const list: string[] = []
  let shot = 0
  let at = 0
  while ((await page.evaluate(() => (window as unknown as Seen).__scenes.length)) < scenes) {
    const file = join(frames, `f${String(shot++).padStart(5, "0")}.png`)
    await stage.screenshot({ path: file })
    const now = Date.now() - began
    list.push(`file '${file}'\nduration ${((now - at) / 1000).toFixed(3)}`)
    at = now
  }
  await writeFile(join(frames, "list.txt"), `${list.join("\n")}\n`)
  execFileSync("ffmpeg", [
    "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(frames, "list.txt"),
    "-vf", "fps=10,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
    OUT,
  ])
  console.log(`${OUT}  ${shot} frames, ${(at / 1000).toFixed(1)}s`)
} finally {
  await browser.close()
  server.kill()
  await rm(frames, { recursive: true, force: true })
}
