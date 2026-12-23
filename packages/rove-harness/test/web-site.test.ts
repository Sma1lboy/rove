import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, expect, it } from "vitest"

const SITE = resolve(import.meta.dirname, "../e2e/web-site.ts")
const web = mkdtempSync(join(tmpdir(), "rove-walk-src-"))
const walks: ChildProcess[] = []

afterEach(() => {
  for (const walk of walks) walk.kill("SIGKILL")
  rmSync(web, { recursive: true, force: true })
})

async function openWalk() {
  const code = `const { openWebSite } = await import(${JSON.stringify(SITE)})
const site = await openWebSite(undefined, ${JSON.stringify(web)})
console.log(JSON.stringify({ origin: site.origin, temp: process.env.TMPDIR }))
process.stdin.once("data", () => { site.close(); process.exit(0) })`
  const { ROVE_WEB_SITE_DIR: _, ...env } = process.env
  const child = spawn("bun", ["-e", code], { env, stdio: ["pipe", "pipe", "inherit"] })
  walks.push(child)
  const line = await new Promise<string>((done, fail) => {
    child.stdout.once("data", (chunk) => done(String(chunk)))
    child.once("exit", (code) => fail(new Error(`the walk exited ${code} before it opened`)))
  })
  const { origin, temp } = JSON.parse(line) as { origin: string; temp: string }
  return {
    temp,
    page: async () => (await fetch(`${origin}/index.html`)).text(),
    finish: () =>
      new Promise((done) => {
        child.once("exit", done)
        child.stdin.write("done")
      }),
  }
}

it.skipIf(process.platform === "win32")(
  "walks running at once keep their own build, and one started after a source change sees the change",
  async () => {
    symlinkSync(resolve(import.meta.dirname, "../../rove-web/node_modules"), join(web, "node_modules"))
    writeFileSync(join(web, "vite.walks.config.ts"), "export default {}")
    writeFileSync(join(web, "index.html"), "<p>before</p>")
    const first = await openWalk()
    writeFileSync(join(web, "index.html"), "<p>after</p>")
    const later = await Promise.all([openWalk(), openWalk()])

    expect(await first.page()).toContain("before")
    await later[0]?.finish()
    expect(await later[1]?.page()).toContain("after")
    expect(await first.page()).toContain("before")

    await Promise.all([first.finish(), later[1]?.finish()])
    expect([first, ...later].filter((walk) => existsSync(walk.temp))).toEqual([])
  },
  60_000,
)
