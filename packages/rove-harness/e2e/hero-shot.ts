
import { resolve } from "node:path"
import { chromium } from "@playwright/test"
import { clickText, look } from "./hero-capture.ts"
import { fixtureAuthHeaders, HERO_PTY_PORT, HERO_WEB_PORT } from "./hero-env.ts"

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
}
const MODIFIERS: Record<string, string> = { ctrl: "Control", alt: "Alt", shift: "Shift", cmd: "Meta", meta: "Meta" }

function chord(token: string): string {
  const parts = token.toLowerCase().split("+")
  const key = parts.pop() ?? ""
  const mods = parts.map((part) => MODIFIERS[part] ?? part)
  return [...mods, KEY_NAMES[key] ?? (key.length === 1 ? key : key.charAt(0).toUpperCase() + key.slice(1))].join("+")
}

const args = process.argv.slice(2)
function flag(name: string, fallback: number): number {
  const raw = args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
  if (raw === undefined) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name} must be a positive number, got ${raw}`)
  return value
}

const out = resolve(args.find((arg) => arg.startsWith("--out="))?.slice(6) ?? "test-results/hero-shot.png")
const deviceScaleFactor = flag("scale", 1)
const width = flag("width", 1280)
const height = flag("height", 800)
const tokens = args.filter((arg) => !arg.startsWith("--"))
const runId = `hero-${Date.now()}`

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor })
  const wp = args.find((a) => a.startsWith("--wallpaper="))?.slice(12)
  const wallpaper = wp ? `&wallpaper=${encodeURIComponent(wp)}` : ""
  await page.goto(`http://localhost:${HERO_WEB_PORT}/harness?run=${runId}${wallpaper}`).catch(() => {
    throw new Error(`no server on :${HERO_WEB_PORT} — start \`bun e2e/hero-serve.ts\` first`)
  })
  await page.getByTestId("opentui-harness").waitFor({ timeout: 15_000 })
  const buffer = page.getByTestId("opentui-buffer")
  await page.waitForFunction((el) => el?.textContent?.includes("orbit-sdk"), await buffer.elementHandle(), {
    timeout: 60_000,
  })
  await page.getByTestId("opentui-terminal").click({ position: { x: 24, y: Math.min(400, height - 80) } })
  try {
    for (const token of tokens) {
      if (token.startsWith("text:")) await page.keyboard.type(token.slice(5), { delay: 25 })
      else if (token.startsWith("wait:")) await page.waitForTimeout(Number(token.slice(5)))
      else if (token.startsWith("click:")) await clickText(page, token.slice(6))
      else if (token.startsWith("menu:")) await clickText(page, token.slice(5), 0, { button: "right" })
      else if (token.startsWith("see:")) {
        const until = Date.now() + 40_000
        for (let i = 1; ; i++) {
          const seen = await look(page, token.slice(4), 1_000)
          await page.screenshot({ path: out.replace(/\.png$/, `-wait-${String(i).padStart(2, "0")}.png`) })
          if (seen) break
          if (Date.now() > until) throw new Error(`not on screen: ${token.slice(4)}`)
        }
      } else if (token.startsWith("shot:")) await page.screenshot({ path: resolve(token.slice(5)) })
      else await page.keyboard.press(chord(token))
      await page.waitForTimeout(300)
    }
  } catch (err) {
    await page.screenshot({ path: out })
    throw err
  }
  await page.waitForTimeout(1_200)
  await page.screenshot({ path: out })
  await page.request
    .post(`http://127.0.0.1:${HERO_PTY_PORT}/pty/close`, { data: { tab: `visual-${runId}` }, headers: fixtureAuthHeaders() })
    .catch(() => {})
  console.log(out)
} finally {
  await browser.close()
}
