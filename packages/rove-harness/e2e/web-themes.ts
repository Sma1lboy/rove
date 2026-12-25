import { mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { engine } from "./browser.ts"
import { done, matching, plan } from "./steps.ts"
import { SIZES, STEP_MS, type Size, click, settle } from "./web-align-open.ts"
import { SCENES } from "./web-align-scenes.ts"
import { openWebSite } from "./web-site.ts"
import { type Look, type Scheme, readLook } from "./web-themes-page.ts"

const PAGES = [
  "home",
  "session-terminal",
  "session-chat-open",
  "session-overlap",
  "bot-chat",
  "panel-files-changes",
  "file-json",
  "doc-view",
  "doc-edit",
  "doc-history",
  "inbox",
  "kanban",
  "settings-general",
  "settings-appearance",
]
const SAME_IN_BOTH = new Set(["--scrim", "--scroll-thumb-now"])
const FEWEST_TEXTS = 5
const SCHEMES: readonly Scheme[] = ["light", "dark"]
const ONLY = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7)
const OUT = resolve(process.env.ROVE_THEMES_DIR ?? join(import.meta.dirname, "../../../.scratch/web-themes"))

const names = matching(PAGES, ONLY, (name, only) => name === only)
const sizes: readonly Size[] = [1440, 390]
const jobs = names.flatMap((name) => sizes.map((size) => ({ name, size })))
plan(jobs.length * SCHEMES.length)

await mkdir(OUT, { recursive: true })
const site = await openWebSite()
const browser = await engine.launch()
const wrong = new Map<string, string[]>()
const thin = new Set<string>()
const say = (what: string, where: string) => void wrong.set(what, [...(wrong.get(what) ?? []), where])

async function look({ name, size }: (typeof jobs)[number]): Promise<void> {
  const scene = SCENES.find((one) => one.name === name)
  const steps = size === 390 && scene?.phone !== undefined ? scene.phone : scene?.steps
  if (!steps) throw new Error(`${name} has no way to open at ${size}`)
  const context = await browser.newContext({ viewport: SIZES[size], colorScheme: "light", hasTouch: size === 390, reducedMotion: "reduce" })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    await page.goto(`${site.origin}/demo.html?bots`)
    await page.getByText("payments-api").first().waitFor()
    for (const step of steps) await click(page, step)
    await page.mouse.move(0, 0)
    await settle(page)
    const looks: Partial<Record<Scheme, Look>> = {}
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme })
      await page.waitForFunction((want) => document.documentElement.style.colorScheme === want, scheme, { timeout: STEP_MS })
      await page.screenshot({ path: join(OUT, `${name}-${size}-${scheme}.png`) })
      const seen = await page.evaluate(readLook, scheme)
      if (seen.texts < FEWEST_TEXTS) say(`only ${seen.texts} texts could be read`, `${name} @${size} ${scheme}`)
      for (const one of seen.wrong) say(one, `${name} @${size} ${scheme}`)
      for (const one of seen.thin) thin.add(one)
      looks[scheme] = seen
      done()
    }
    const [light, dark] = [looks.light?.colours ?? {}, looks.dark?.colours ?? {}]
    for (const variable of new Set([...Object.keys(light), ...Object.keys(dark)]))
      if (light[variable] === dark[variable] && !SAME_IN_BOTH.has(variable))
        say(`${variable} is ${light[variable]} in the light and in the dark theme`, `${name} @${size}`)
  } finally {
    await context.close()
  }
}

try {
  const queue = [...jobs]
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await look(job)
  }
  await Promise.all(Array.from({ length: 3 }, worker))
} finally {
  await browser.close()
  site.close()
}

for (const one of thin) console.log(`· ${one}, below 4.5`)
for (const [what, where] of wrong) console.log(`✗ ${what}\n    ${where.slice(0, 4).join(", ")}${where.length > 4 ? ` and ${where.length - 4} more` : ""}`)
console.log(`${wrong.size} wrong colour(s) on ${jobs.length} pages in both themes; pictures in ${OUT}`)
process.exit(wrong.size ? 1 : 0)
