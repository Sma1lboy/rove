import { expect, test } from "bun:test"
import { join } from "node:path"
import { importLocaleAgain, retryChunk } from "../src/desktop/version-reload.ts"

function render(failing: string) {
  const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "fixtures/locale-chunks-fail.tsx"), failing])
  if (run.exitCode !== 0) throw new Error(run.stderr.toString())
  return JSON.parse(run.stdout.toString()) as Record<"page" | "notice" | "web" | "action", string>
}

test("a page whose language files fail to load still draws, in English, with a reload button", () => {
  const none = render("zh,en")
  expect(none.page).toBe("<p>Routines|submit|offline</p>")
  expect(none.action).toBe("New session")
  expect(none.notice).toContain("刷新")
  const other = render("zh")
  expect(other.web).toBe("Connecting")
  expect(other.notice).toContain("刷新")
  expect(render("none").notice).toBe("")
}, 30_000)

test("a chunk that fails once is asked for again, and one that keeps failing is given up", async () => {
  let asked = 0
  const flaky = async () => {
    if (++asked < 3) throw new Error("Failed to fetch")
    return "loaded"
  }
  expect(await retryChunk(flaky, [1, 1])).toBe("loaded")
  asked = -10
  await expect(retryChunk(flaky, [1, 1])).rejects.toThrow("Failed to fetch")
  expect(asked).toBe(-7)
})

test("a retry reads the language file's current name, so a new release does not break it", async () => {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      asked.push(new URL(req.url).pathname)
      return Response.json({ locales: { zh: "assets/zh-new.js", en: "https://elsewhere.example/en.js" } })
    },
  })
  const from = `${server.url}assets/shared-old.js`
  try {
    await expect(importLocaleAgain("zh", from)).rejects.toThrow(/assets\/zh-new\.js/)
    await expect(importLocaleAgain("en", from)).rejects.toThrow("no en file")
    expect(asked[0]).toBe("/build.json")
  } finally {
    server.stop(true)
  }
})
