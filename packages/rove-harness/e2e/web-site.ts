import { accessSync, constants, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { type Route, chromium } from "@playwright/test"
import { useOwnTemp } from "../../../scripts/pre-pr-env.mjs"

const WEB = resolve(import.meta.dirname, "../../rove-web")

async function run(cmd: string[], cwd: string): Promise<void> {
  const child = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`${cmd.join(" ")} exited ${code}\n${out}${err}`)
}

const buildSite = (dir: string, web: string) =>
  run(["bun", "x", "vite", "build", "--config", "vite.walks.config.ts", "--outDir", dir, "--emptyOutDir"], web)

async function haveChromium(): Promise<void> {
  const missing = await chromium.launch().then(
    async (browser) => (await browser.close(), null),
    (err: Error) => err,
  )
  if (!missing) return
  if (!missing.message.includes("Executable doesn't exist")) throw missing
  const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (browsers && existsSync(browsers)) accessSync(browsers, constants.W_OK)
  await run(["bun", "x", "playwright", "install", "chromium"], resolve(import.meta.dirname, ".."))
}

export async function openWebSite(url?: string, web = WEB): Promise<{ origin: string; dir?: string; close: () => void }> {
  if (url) return { origin: url, close: () => {} }
  const shared = process.env.ROVE_WEB_SITE_DIR
  const dir = shared ?? join(useOwnTemp(), "site")
  if (!shared) await buildSite(dir, web)
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url)
      const file = Bun.file(join(dir, pathname))
      if (!(await file.exists())) return new Response("", { status: 404 })
      return new Response(file, pathname.endsWith(".ts") ? { headers: { "Content-Type": "text/javascript" } } : {})
    },
  })
  return {
    origin: server.url.origin,
    dir,
    close: () => void server.stop(true),
  }
}

export const siteFile = (route: Route) =>
  route.fetch().catch((err: Error) => {
    console.log(`  the site dropped ${route.request().url()} (${err.message.split("\n")[0]}), asking again`)
    return route.fetch()
  })

if (import.meta.main) {
  const dir = process.argv[2]
  if (!dir) throw new Error("usage: bun e2e/web-site.ts <out-dir>")
  await Promise.all([haveChromium(), buildSite(resolve(dir), WEB)])
}
