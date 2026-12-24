import { join, resolve } from "node:path"
import type { Browser, BrowserContext } from "@playwright/test"
import { step } from "./steps.ts"

const PUBLIC = resolve(import.meta.dirname, "../../rove-web/public")
const SETTLE_MS = 1_200
const DEADLINE_MS = 180_000
const BARE = /^\/bare\/((?:widget|artifact)-frame\.html)$/

export function bareFrame(pathname: string): Response | null {
  const file = BARE.exec(pathname)?.[1]
  return file ? new Response(Bun.file(join(PUBLIC, file)), { headers: { "Content-Type": "text/html" } }) : null
}

export async function relayedFrame(relay: string, pathname: string): Promise<Response> {
  const from = await fetch(relay + pathname, { redirect: "manual", signal: AbortSignal.timeout(SETTLE_MS * 5) })
  const headers = new Headers(from.headers)
  for (const name of ["Content-Encoding", "Content-Length", "Transfer-Encoding"]) headers.delete(name)
  const redirected = from.status >= 300 && from.status < 400
  return new Response(redirected ? null : await from.arrayBuffer(), { status: from.status, headers })
}

export function checklist(name: string): { failures: string[]; expect: (ok: boolean, what: string) => void } {
  const failures: string[] = []
  let last = "nothing yet"
  setTimeout(() => {
    console.error(`${name}: gave up after ${DEADLINE_MS / 1000} s, waiting for whatever follows "${last}"`)
    process.exit(1)
  }, DEADLINE_MS).unref()
  return {
    failures,
    expect: (ok, what) => {
      step()
      console.log(`${ok ? "ok  " : "FAIL"} ${what}`)
      last = what
      if (!ok) failures.push(what)
    },
  }
}

export async function refusesStrangers(
  browser: Browser | BrowserContext,
  name: "widget" | "artifact",
  message: Record<string, unknown>,
  base: string,
  away: string,
  expect: (ok: boolean, what: string) => void,
): Promise<void> {
  const response = await fetch(`${base}/${name}-frame.html`)
  const policy = response.headers.get("Content-Security-Policy") ?? ""
  expect(response.ok, `the ${name} frame is served (${response.status})`)
  expect(
    /^sandbox allow-scripts;/.test(policy) && policy.includes("frame-ancestors 'self'"),
    `the ${name} frame's headers sandbox it and keep other sites out`,
  )
  expect(response.headers.get("X-Content-Type-Options") === "nosniff", `the ${name} frame is sent with nosniff`)

  for (const [how, path] of [["with its headers", ""], ["on a host that sends none", "/bare"]] as const) {
    const page = await browser.newPage()
    await page.goto(`${away}/leak`)
    const said = await page.evaluate(
      async ([src, data, ms]) => {
        const heard: unknown[] = []
        addEventListener("message", (event) => heard.push(event.data))
        const embed = document.createElement("iframe")
        embed.src = src as string
        const boxed = document.createElement("iframe")
        boxed.setAttribute("sandbox", "allow-scripts")
        boxed.src = src as string
        document.body.append(embed, boxed)
        const win = window.open(src as string)
        await new Promise((done) => setTimeout(done, ms as number))
        for (const target of [embed.contentWindow, boxed.contentWindow, win]) target?.postMessage(data, "*")
        await new Promise((done) => setTimeout(done, ms as number))
        return heard
      },
      [`${base}${path}/${name}-frame.html`, message, SETTLE_MS] as const,
    )
    const frames = page
      .context()
      .pages()
      .flatMap((p) => p.frames())
      .filter((f) => f.url().includes(`${name}-frame`))
    const shown = await Promise.all(frames.map((f) => f.evaluate(() => document.documentElement.innerHTML).catch(() => "")))
    if (path === "") expect(said.length === 0, `another site hears nothing from the ${name} frame ${how} (${said.length})`)
    expect(
      frames.length > 0 && !shown.some((html) => html.includes("PLANTED")),
      `another site that embeds or opens the ${name} frame ${how} cannot fill it (${frames.length} up)`,
    )
    await page.close()
  }
}
