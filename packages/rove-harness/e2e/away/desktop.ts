import { chmod, readdir, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { SLEPT_MS, comeBack, leave, must, restartBridge, restartDaemon, roveAsync, row, taskApi, chatCount, chatShows, until } from "./harness.ts"
import { A, type Scenario, WEB_DIST, caughtUp, go, missed, openChat, sendOnce } from "./steps.ts"

export const DESKTOP: readonly Scenario[] = [
  {
    id: "desktop-engine-found-late",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      const title = "Engine found late"
      await openChat(run, A)
      const late = join(w.a.home.home, "late-claude")
      await writeFile(late, `#!/bin/sh\nsleep 6\nexec "${process.execPath}" "${join(import.meta.dirname, "claude.mjs")}" "$@"\n`)
      await chmod(late, 0o755)
      taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", title, "--command", late, "--start"])
      await run.step("a session whose engine starts a few seconds late shows", () => row(page, title).click())
      await run.step(
        "its chat tab shows once the engine is found",
        () => page.locator("button:has(svg.tabler-icon-message-circle), [data-block-tab^='chat:']:has(svg.tabler-icon-message-circle)").filter({ visible: true }).first().waitFor({ timeout: 25_000 }),
        25_000,
      )
    },
  },
  {
    id: "desktop-baseline",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      await openChat(run, A)
      await sendOnce(run, A, "a send with nobody away")
    },
  },
  {
    id: "desktop-long-idle",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("the page leaves (hidden, frozen)", () => leave(page, true))
      await missed(run, "idle")
      taskApi(w, ["add", "--repo", w.a.repo, "--no-parent", "--title", "Made while away", "--command", "claude", "--start"])
      const seeded = (taskApi(w, ["list", "--fields", "id,title"]) as { tasks: { id: string; title: string }[] }).tasks
      const id = (title: string) => seeded.find((t) => t.title === title)?.id ?? ""
      taskApi(w, ["update", "--task-id", id("Add rate limiting to /auth"), "--title", "Renamed while away"])
      taskApi(w, ["archive", "--task-id", id("Fix login redirect loop")])
      await Bun.sleep(2000)
      await run.step("the page comes back", () => comeBack(page, true))
      await caughtUp(run, "idle")
      await run.step("a session renamed while away shows its new name", () => row(page, "Renamed while away").waitFor())
      await run.step("a session archived while away is gone from the sidebar", () =>
        row(page, "Fix login redirect loop").waitFor({ state: "detached" }),
      )
      await run.step("a session made while away is there and opens", async () => {
        await go(page, "Made while away")
        await page.locator('[data-tp-part="transcript"]').filter({ visible: true }).first().waitFor()
        await Bun.sleep(1000)
        must((await chatCount(page, "First answer in")) === 0, "it shows another session's chat")
      })
      await run.step(`back to ${A}`, async () => {
        await go(page, A)
        await chatShows(page, "idle: reply to A while away")
      })
      await sendOnce(run, A, "sent after a long idle")
    },
  },
  {
    id: "desktop-sleep",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("the laptop sleeps (frozen page, connection left open but dead)", async () => {
        await leave(page, true)
        w.hop.zombify()
      })
      await missed(run, "sleep")
      await run.step("the laptop wakes", () => comeBack(page, true, SLEPT_MS))
      await caughtUp(run, "sleep", 25_000)
      await sendOnce(run, A, "sent after sleep")
    },
  },
  {
    id: "desktop-bridge-restart",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("the page is hidden", () => leave(page, false))
      await run.step("the bridge restarts, replies land while it is down", () => restartBridge(w, () => missed(run, "bridge")))
      await run.step("the page comes back", () => comeBack(page, false))
      await caughtUp(run, "bridge", 25_000)
      await sendOnce(run, A, "sent after a bridge restart")
    },
  },
  {
    id: "desktop-daemon-restart",
    viewport: "desktop",
    engine: "chromium",
    ci: false,
    async body(run) {
      const { page, w } = run
      await openChat(run, A)
      await run.step("the page is hidden", () => leave(page, false))
      await run.step("the daemon restarts", async () => restartDaemon(w), 60_000)
      await missed(run, "daemon")
      await run.step("the page comes back", () => comeBack(page, false))
      await caughtUp(run, "daemon", 25_000)
      await sendOnce(run, A, "sent after a daemon restart")
    },
  },
  {
    id: "desktop-rebuilt",
    viewport: "desktop",
    engine: "chromium",
    ci: false,
    async body(run) {
      const { page } = run
      await openChat(run, A)
      await run.step("the page is hidden", () => leave(page, false))
      const assets = join(WEB_DIST, "assets")
      const moved: string[] = []
      const restore = async () => {
        for (const f of moved.splice(0)) await rename(join(assets, `${f}.away`), join(assets, f)).catch(() => {})
      }
      let reloads = 0
      const t0 = Date.now()
      page.on("response", (r) => { if (r.status() >= 400 || (reloads === 0 && r.url().includes("/assets/"))) console.log("DBG", Date.now() - t0, r.status(), r.url().split("/").pop()) })
      page.on("framenavigated", (f) => console.log("DBG", Date.now() - t0, "nav", f.url().slice(-40)))
      await page.evaluate(() => addEventListener("vite:preloadError", (e) => console.log("DBGP", document.hidden, document.activeElement?.tagName, String(Reflect.get(e, "payload")).slice(0, 200)), true))
      page.on("console", (m) => { if (m.text().startsWith("DBGP")) console.log(Date.now() - t0, m.text()) })
      try {
        await run.step("the web client is rebuilt (the chunks this page knows are gone, a reload gets the new ones)", async () => {
          const entry = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((s) => s.src.split("/").pop()),
          )
          for (const f of await readdir(assets)) {
            if (entry.includes(f) || !f.endsWith(".js")) continue
            await rename(join(assets, f), join(assets, `${f}.away`))
            moved.push(f)
          }
          must(moved.length > 0, "no lazy chunks found to remove")
          await page.route((url) => url.pathname === "/", async (route) => {
            reloads++
            await restore()
            await route.continue()
          })
        })
        await run.step("the page comes back and stays while the cursor is in the message box", async () => {
          console.log("DBG", Date.now() - t0, "back")
          await comeBack(page, false)
          await Bun.sleep(3000)
          must(reloads === 0, "the page reloaded under the cursor")
        })
        await run.step("pressing Routines once reloads the page and lands there", async () => {
          await page.getByText("Routines", { exact: true }).filter({ visible: true }).first().click()
          must(await until(async () => reloads > 0, 10_000), "the page kept the old build")
          await page.getByText("Weekly dependency audit").filter({ visible: true }).first().waitFor()
        })
        for (const [name, shows] of [
          ["Issues", "PRs waiting on me"],
          ["Settings", "Appearance"],
        ] as const) {
          await run.step(`${name} opens and shows "${shows}"`, async () => {
            await page.getByText(name, { exact: true }).filter({ visible: true }).first().click()
            await page.getByText(shows).filter({ visible: true }).first().waitFor()
          })
        }
        must(reloads === 1, `the page reloaded ${reloads} times`)
      } finally {
        await restore()
      }
    },
  },
  {
    id: "desktop-prompt-while-away",
    viewport: "desktop",
    engine: "chromium",
    ci: true,
    async body(run) {
      const { page, w } = run
      const title = "Asked while the page was away"
      await openChat(run, A)
      await run.step("a question asked while the page is here shows", async () => {
        const here = roveAsync(w, ["api", "prompt", "--title", "Asked while here", "--timeout", "20000"])
        try {
          await page.getByText("Asked while here").filter({ visible: true }).first().waitFor()
          await page.keyboard.press("Escape")
        } finally {
          here.kill()
        }
      })
      await run.step("the page loses its connection", async () => {
        await leave(page, false)
        w.hop.cut()
        w.hop.offline(true)
      })
      const asked = roveAsync(w, ["api", "prompt", "--title", title, "--timeout", "40000"])
      try {
        await Bun.sleep(2000)
        w.hop.offline(false)
        await run.step("the page comes back", () => comeBack(page, false))
        await run.step("the question asked meanwhile is on screen", () => page.getByText(title).filter({ visible: true }).first().waitFor({ timeout: 20_000 }), 20_000)
        await run.step("once closed it does not come back after a reload", async () => {
          await page.keyboard.press("Escape")
          await page.getByText(title).filter({ visible: true }).first().waitFor({ state: "hidden" })
          await page.reload()
          await page.locator("textarea").filter({ visible: true }).first().waitFor()
          await Bun.sleep(2000)
          must((await page.getByText(title).filter({ visible: true }).count()) === 0, "the closed question showed again")
        })
      } finally {
        asked.kill()
      }
    },
  },
]
