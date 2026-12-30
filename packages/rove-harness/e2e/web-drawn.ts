import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { KINDS, type Kind, kindSite } from "./markup/kinds.ts"
import { matching, step } from "./steps.ts"

const DRAW = resolve(import.meta.dirname, "../../rove-web/src/browser/draw")
const SHOTS = process.env.ROVE_DRAWN_SHOTS
const LOOKS = ["1440-light", "1440-dark", "390-light", "390-dark"] as const
const MOST_OFF = 0.6
const MOST_MS = 1000
const kind = process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium
const failures: string[] = []

interface Drawn {
  readonly svg: string
  readonly width: number
  readonly height: number
  readonly gaps: readonly { readonly what: string; readonly share: number }[]
}

async function bundled(root: string, name: string, source: string): Promise<string> {
  const entry = join(root, `${name}.ts`)
  await writeFile(entry, source)
  const built = await Bun.build({ entrypoints: [entry], format: "iife", target: "browser" })
  const [out] = built.outputs
  if (!built.success || !out) throw new Error(built.logs.join("\n"))
  return out.text()
}

const compare = (easel: Page, real: string, drawing: Drawn, scale: number) =>
  easel.evaluate(
    async ([real, drawing, scale]) => {
      const since = performance.now()
      const canvas: HTMLCanvasElement = await Reflect.get(window, "__rovePixels")(drawing, "#fff", scale)
      const ms = performance.now() - since
      const img = new Image()
      img.src = `data:image/png;base64,${real}`
      await img.decode()
      const [w, h] = [Math.min(img.width, canvas.width), Math.min(img.height, canvas.height)]
      const sheet = Object.assign(document.createElement("canvas"), { width: w, height: h })
      const pen = sheet.getContext("2d") as CanvasRenderingContext2D
      pen.drawImage(img, 0, 0)
      const a = pen.getImageData(0, 0, w, h).data
      const b = (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, w, h).data
      const out = pen.createImageData(w, h)
      const differs = (i: number, j: number) => Math.max(Math.abs(a[i]! - b[j]!), Math.abs(a[i + 1]! - b[j + 1]!), Math.abs(a[i + 2]! - b[j + 2]!)) > 48
      let off = 0
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4
          let bad = differs(i, i)
          for (let dy = -scale; bad && dy <= scale; dy++)
            for (let dx = -scale; bad && dx <= scale; dx++) {
              const [nx, ny] = [x + dx, y + dy]
              if (nx >= 0 && ny >= 0 && nx < w && ny < h) bad = differs(i, (ny * w + nx) * 4)
            }
          if (bad) off++
          const grey = 255 - (255 - (a[i]! + a[i + 1]! + a[i + 2]!) / 3) * 0.25
          out.data.set(bad ? [255, 0, 0, 255] : [grey, grey, grey, 255], i)
        }
      pen.putImageData(out, 0, 0)
      return { off: (off / (w * h)) * 100, ms, drawn: canvas.toDataURL(), diff: sheet.toDataURL(), size: [img.width, img.height, canvas.width, canvas.height] }
    },
    [real, drawing, scale] as const,
  )

const save = (name: string, data: string) => writeFile(join(SHOTS as string, `${kind.name()}-${name}.png`), Buffer.from(data.replace(/^data:[^,]*,/, ""), "base64"))

const root = await mkdtemp(join(tmpdir(), "rove-drawn-"))
let browser: Browser | null = null
let site: ReturnType<typeof kindSite> | null = null
const late = setTimeout(() => {
  console.error("comparing drawn pages took over five minutes")
  process.exit(1)
}, 300_000)
try {
  if (SHOTS) await mkdir(SHOTS, { recursive: true })
  const script = await bundled(root, "page", `import { drawPage } from ${JSON.stringify(join(DRAW, "page.ts"))}\nReflect.set(window, "__roveDraw", drawPage)`)
  const easelScript = await bundled(root, "easel", `import { pixelsOf, shadeAt } from ${JSON.stringify(join(DRAW, "pixels.ts"))}\nObject.assign(window, { __rovePixels: pixelsOf, __roveShade: shadeAt })`)
  browser = await kind.launch({ args: kind === chromium ? ["--disable-lcd-text"] : [] })
  const photo = await browser.newPage({ viewport: { width: 640, height: 420 } })
  const blank = kindSite(new Uint8Array())
  await photo.goto(blank.at("/photo.svg"))
  site = kindSite(await photo.screenshot())
  await blank.stop()
  const kinds = matching(KINDS, process.env.ROVE_DRAWN_ONLY, (one: Kind, asked) => asked.split(",").includes(one.name))
  for (const look of LOOKS) {
    const [wide, colorScheme] = look.split("-") as [string, "light" | "dark"]
    const small = wide === "390"
    const scale = small ? 2 : 1
    const viewport = { width: Number(wide), height: small ? 844 : 900 }
    const context = await browser.newContext({ viewport, deviceScaleFactor: scale, colorScheme })
    const easel = await context.newPage()
    await easel.addScriptTag({ content: easelScript })
    const shade = await easel.evaluate((at) => Reflect.get(window, "__roveShade")(at) as Promise<number>, scale)
    for (const { name, path, scroll, gaps = [] } of kinds) {
      const page = await context.newPage()
      await page.goto(site.at(path))
      await page.evaluate(async (top) => {
        await document.fonts.ready
        scrollTo({ top, behavior: "instant" })
      }, scroll)
      await page.waitForTimeout(500)
      const width = await page.evaluate(() => document.documentElement.clientWidth)
      const real = (await page.screenshot({ clip: { x: 0, y: 0, width, height: viewport.height } })).toString("base64")
      await page.addScriptTag({ content: script })
      const { drawing, ms } = await page.evaluate(async (shade) => {
        const since = performance.now()
        const drawing = (await Reflect.get(window, "__roveDraw")(window, { top: 0, bottom: 1, from: 0, to: 1, dark: false, shade })) as Drawn
        return { drawing, ms: performance.now() - since }
      }, shade)
      const got = await compare(easel, real, drawing, scale)
      const lost = new Set(drawing.gaps.map((one) => one.what))
      const allowed = MOST_OFF + 100 * drawing.gaps.reduce((sum, one) => sum + one.share, 0)
      const time = ms + got.ms
      const named = [...lost].every((one) => gaps.includes(one)) && (small || gaps.every((one) => lost.has(one)))
      const ok = got.off <= allowed && time < MOST_MS && named && Math.abs(got.size[0]! - got.size[2]!) <= 1
      step()
      console.log(`${ok ? "✓" : "✗"} ${name} ${look}: ${got.off.toFixed(2)}% differs, ${time.toFixed(0)} ms${lost.size > 0 ? `, says it lacks ${[...lost].join(", ")}` : ""}`)
      if (!ok) failures.push(`${name} ${look}: ${JSON.stringify({ off: got.off, allowed, time, lost: [...lost], expected: gaps, size: got.size })}`)
      if (SHOTS) await Promise.all([save(`${name}-${look}-real`, real), save(`${name}-${look}-drawn`, got.drawn), save(`${name}-${look}-diff`, got.diff)])
      await page.close()
    }
    await context.close()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  clearTimeout(late)
  await browser?.close()
  await site?.stop()
  await rm(root, { recursive: true, force: true })
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("drawn: all pages match the screen")
process.exit(0)
