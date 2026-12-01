
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { gzipSync } from "node:zlib"
import { chromium } from "@playwright/test"
import { look, REPO_ROOT } from "../hero-capture.ts"
import { fixtureAuthHeaders, HERO_PTY_PORT, HERO_WEB_PORT } from "../hero-env.ts"
import { castPath, type Film, type TakeSession, VIEWPORT } from "./film.ts"
import { assertColorProbes, castGrid } from "./probe.ts"
import { assertCastClean, redactCast } from "./redact.ts"
import { openReplay } from "./render.ts"

const forbiddenLiterals: string[] = []

export function forbidLiteral(value: string): void {
  const v = value.trim()
  if (v.length >= 12) forbiddenLiterals.push(v)
}

async function pty(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`http://127.0.0.1:${HERO_PTY_PORT}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...fixtureAuthHeaders() },
  })
  if (!res.ok && res.status !== 404) throw new Error(`${path}: HTTP ${res.status}`)
  return res
}

export async function take(film: Film): Promise<string> {
  const runId = `take-${film.name}-${Date.now()}`
  const tab = `visual-${runId}`
  const wallpaper = film.wallpaper ? `&wallpaper=${encodeURIComponent(film.wallpaper)}` : ""
  const url = `http://localhost:${HERO_WEB_PORT}/harness?run=${runId}${wallpaper}`
  const browser = await chromium.launch({ headless: true })
  let cast: string | null = null
  let failed: unknown = null
  try {
    const page = await browser.newPage({ viewport: film.viewport ?? VIEWPORT })
    await page.goto(url)
    await page.getByTestId("opentui-harness").waitFor({ timeout: 15_000 })
    await look(page, film.ready ?? "orbit-sdk", 60_000)
    await page.getByTestId("opentui-terminal").click({ position: { x: 24, y: 400 } })
    await page.waitForTimeout(2_000)
    const cue = async (label: string): Promise<void> => {
      const res = await pty("/pty/mark", { method: "POST", body: JSON.stringify({ tab, label }) })
      if (res.status === 404) throw new Error("the PTY sidecar is not recording — restart hero-serve.ts")
    }
    const session: TakeSession = {
      async close() {
        await pty("/pty/close", { method: "POST", body: JSON.stringify({ tab }) })
      },
      async reopen() {
        await page.goto(url)
        await page.getByTestId("opentui-harness").waitFor({ timeout: 15_000 })
      },
    }
    await film.take(page, cue, session).catch((err: unknown) => {
      failed = err
    })
  } finally {
    cast = await (await pty(`/pty/cast?tab=${tab}`)).text()
    await pty("/pty/close", { method: "POST", body: JSON.stringify({ tab }) })
    await browser.close()
  }
  if (!cast) throw new Error(`no recording for ${tab}`)
  const redacted = redactCast(cast, forbiddenLiterals)
  try {
    if (failed) throw failed
    await assertCastClean(redacted, forbiddenLiterals)
    await probeTake(film, redacted)
  } catch (err) {
    const rejected = join(REPO_ROOT, ".scratch", "film", `${film.name}.rejected.cast.gz`)
    await mkdir(dirname(rejected), { recursive: true })
    await writeFile(rejected, gzipSync(redacted, { level: 9 }))
    throw new Error(`${err instanceof Error ? err.message : String(err)}\nrejected take kept at ${rejected}`)
  }
  const path = castPath(film.name)
  await writeFile(path, gzipSync(redacted, { level: 9 }))
  await film.afterTake?.()
  return path
}

async function probeTake(film: Film, cast: string): Promise<void> {
  if (!film.colorProbes?.length) return
  const browser = await chromium.launch({ headless: true })
  try {
    const { page, markers } = await openReplay(browser, `http://localhost:${HERO_WEB_PORT}`, film, cast)
    await assertColorProbes(page, film, markers, castGrid(cast))
  } finally {
    await browser.close()
  }
}
