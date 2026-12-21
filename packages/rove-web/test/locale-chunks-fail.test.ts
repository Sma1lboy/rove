import { expect, test } from "bun:test"
import { join } from "node:path"
import { retryChunk } from "../src/desktop/version-reload.ts"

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
