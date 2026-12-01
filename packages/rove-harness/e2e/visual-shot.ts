
import { resolve } from "node:path"
import { chromium } from "@playwright/test"
import { fixtureAuthHeaders, VISUAL_PTY_PORT, VISUAL_WEB_PORT } from "./visual-fixture.ts"

const KEY_NAMES: Record<string, string> = {
  enter: "Enter",
  return: "Enter",
  esc: "Escape",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  pageup: "PageUp",
  pagedown: "PageDown",
  pgup: "PageUp",
  pgdn: "PageDown",
  home: "Home",
  end: "End",
  delete: "Delete",
  del: "Delete",
}
const MODIFIERS: Record<string, string> = { ctrl: "Control", alt: "Alt", shift: "Shift", cmd: "Meta", meta: "Meta" }

function chord(token: string): string {
  const parts = token.toLowerCase().split("+")
  const key = parts.pop() ?? ""
  const mods = parts.map((part) => MODIFIERS[part] ?? part)
  if (mods.length === 1 && mods[0] === "Shift" && /^[a-z]$/.test(key)) return key.toUpperCase()
  return [...mods, KEY_NAMES[key] ?? (key.length === 1 ? key : key.charAt(0).toUpperCase() + key.slice(1))].join("+")
}

const args = process.argv.slice(2)
const outArg = args.find((arg) => arg.startsWith("--out="))?.slice(6)
const out = resolve(outArg ?? "test-results/visual-shot.png")
const scaleArg = args.find((arg) => arg.startsWith("--scale="))?.slice(8)
const deviceScaleFactor = scaleArg === undefined ? 1 : Number(scaleArg)
if (!Number.isFinite(deviceScaleFactor) || deviceScaleFactor <= 0) {
  throw new Error(`--scale must be a positive number, got ${JSON.stringify(scaleArg)}`)
}
const hostbgArg = args.find((arg) => arg.startsWith("--hostbg="))?.slice(9)
if (hostbgArg !== undefined && !/^#[0-9a-fA-F]{6}$/.test(hostbgArg)) {
  throw new Error(`--hostbg must be #rrggbb, got ${JSON.stringify(hostbgArg)}`)
}
function dimension(flag: string, fallback: number): number {
  const raw = args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1)
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} must be a positive number, got ${JSON.stringify(raw)}`)
  return value
}
const width = dimension("--width", 1280)
const height = dimension("--height", 800)
const wallpaper = args.find((arg) => arg.startsWith("--wallpaper="))?.slice(12)
const ready = args.find((arg) => arg.startsWith("--ready="))?.slice(8) ?? "fixture-repo"
const noFocusClick = args.includes("--no-focus-click")
const tokens = args.filter((arg) => !arg.startsWith("--"))
const runId = `shot-${Date.now()}`

const browser = await chromium.launch({ headless: true }).catch((error: unknown) => {
  throw new Error(`chromium launch failed: ${error instanceof Error ? error.message : String(error)}`)
})
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor })
  const hostbgQuery = hostbgArg ? `&hostbg=${encodeURIComponent(hostbgArg)}` : ""
  const wallpaperQuery = wallpaper ? `&wallpaper=${encodeURIComponent(wallpaper)}` : ""
  await page
    .goto(`http://localhost:${VISUAL_WEB_PORT}/harness?run=${runId}${hostbgQuery}${wallpaperQuery}`)
    .catch(() => {
      throw new Error(`no server on :${VISUAL_WEB_PORT} — start \`bun run visual:serve\` first`)
    })
  const harness = page.getByTestId("opentui-harness")
  await harness.waitFor({ timeout: 10_000 })
  const buffer = page.getByTestId("opentui-buffer")
  await page.waitForFunction(
    (arg) => arg.el?.textContent?.includes(arg.needle),
    { el: await buffer.elementHandle(), needle: ready },
    { timeout: 45_000 },
  )
  if (!noFocusClick) {
    await page.getByTestId("opentui-terminal").click({ position: { x: 24, y: Math.floor(height / 2) } })
  }
  for (const token of tokens) {
    if (token.startsWith("text:")) await page.keyboard.type(token.slice(5))
    else if (token.startsWith("wait:")) await page.waitForTimeout(Number(token.slice(5)))
    else if (token.startsWith("hover:")) {
      const [x, y] = token.slice(6).split(",").map(Number)
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`hover: needs X,Y, got ${JSON.stringify(token)}`)
      await page.mouse.move(x, y)
    } else if (token.startsWith("click:") || token.startsWith("rclick:")) {
      const right = token.startsWith("rclick:")
      const [x, y] = token.slice(right ? 7 : 6).split(",").map(Number)
      if (!Number.isFinite(x) || !Number.isFinite(y))
        throw new Error(`${right ? "rclick" : "click"}: needs X,Y, got ${JSON.stringify(token)}`)
      await page.mouse.click(x, y, right ? { button: "right" } : undefined)
    } else if (token.startsWith("drag:")) {
      const [x1, y1, x2, y2] = token.slice(5).split(",").map(Number)
      if (![x1, y1, x2, y2].every(Number.isFinite))
        throw new Error(`drag: needs X1,Y1,X2,Y2, got ${JSON.stringify(token)}`)
      await page.mouse.move(x1, y1)
      await page.mouse.down()
      for (let step = 1; step <= 8; step++) {
        await page.mouse.move(x1 + ((x2 - x1) * step) / 8, y1 + ((y2 - y1) * step) / 8)
        await page.waitForTimeout(30)
      }
      await page.mouse.up()
    } else await page.keyboard.press(chord(token))
    await page.waitForTimeout(250)
  }
  await page.waitForTimeout(600)
  await page.screenshot({ path: out })
  await page.request
    .post(`http://127.0.0.1:${VISUAL_PTY_PORT}/pty/close`, { data: { tab: `visual-${runId}` }, headers: fixtureAuthHeaders() })
    .catch(() => {})
  console.log(out)
} finally {
  await browser.close()
}
