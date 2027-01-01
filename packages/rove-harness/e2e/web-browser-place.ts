import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type Locator, chromium, webkit } from "@playwright/test"
import { PREFIX, claim, release, sweepStale } from "./away/cleanup.ts"
import { addressBar } from "./browser-place/address-bar.ts"
import { at, browserColumn, elsewhere, hopFrom, seedFiles, site } from "./browser-place/site.ts"
import { done, matching, plan, step } from "./steps.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const SHOTS = process.env.ROVE_BROWSER_PLACE_SHOTS
const only = process.env.ROVE_BROWSER_PLACE_ONLY
const failures: string[] = []
const check = (what: string, ok: boolean, detail: unknown = "") => {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${detail === "" ? "" : `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`)
  if (!ok) failures.push(what)
}
const same = (what: string, before: number, after: number, slack = 1) =>
  check(what, before > 0 && Math.abs(before - after) <= slack, `before ${before}, after ${after}`)

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let home: Home | null = null
let bridge: Bridge | null = null
let browser: Browser | null = null
let hop: ReturnType<typeof hopFrom> | null = null

const whole = async (bar: Locator, phone: boolean) => {
  if (phone) await bar.focus()
  const said = (await bar.inputValue()).replace(/^(?!https?:)/, "http://")
  if (phone) await bar.blur()
  return said
}
type Viewport = "desktop" | "phone"
type Lacks = "nothing" | "service worker" | "Navigation API"
async function run(viewport: Viewport, lacks: Lacks, url: string, A: string, B: string, dir: string): Promise<void> {
  const name = `${viewport}${lacks === "nothing" ? "" : `, no ${lacks}`}`
  const context = await (browser as Browser).newContext(
    viewport === "phone"
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1600, height: 900 } },
  )
  if (lacks === "service worker") await context.addInitScript(() => Reflect.deleteProperty(Navigator.prototype, "serviceWorker"))
  if (lacks === "Navigation API") await context.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }))
  const seedStorage = {
    "rove.web.panels": JSON.stringify({
      [A]: { columns: [browserColumn(at("/long"), at("/box"))], weights: {} },
      [B]: { columns: [browserColumn(at("/long"))], weights: {} },
    }),
    "rove.web.panelOpen": "1",
    "rove.web.phoneView": JSON.stringify({ [`${A}::tab-1`]: "browser", [`${B}::tab-1`]: "browser" }),
  }
  await context.addInitScript((seed) => {
    if (window !== window.top || localStorage.getItem("rove.web.panels")) return
    for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value)
  }, seedStorage)
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const errors: string[] = []
  page.on("pageerror", (err) => {
    if (!/localhost:\d+\/(assets\/[^ ]*\.woff2|build\.json|[\da-f-]{36})? due to access control checks/.test(err.message)) errors.push(`${err.message} ${err.stack}`)
  })

  const open = async (id: string) => {
    if (viewport === "phone") {
      const list = page.locator(`[data-row='${id}']`).filter({ visible: true }).first()
      for (let i = 0; i < 40 && !(await list.isVisible()); i++) {
        await page.locator('[data-nav="back"]').filter({ visible: true }).last().click({ timeout: 500 }).catch(() => {})
        await page.waitForTimeout(250)
      }
      await list.click()
      const views = page.locator('[data-nav="view"]').filter({ visible: true }).first()
      const shown = page.locator("section[data-kind='browser']").filter({ visible: true }).first()
      await views.or(shown).first().waitFor()
      if (!(await shown.isVisible())) {
        await views.click()
        await page.locator("dialog[open]").getByText("Browser", { exact: true }).click()
      }
    } else await page.locator(`[data-rail-body] [data-row='${id}']`).click()
    await page.locator("section[data-kind='browser']").filter({ visible: true }).first().waitFor()
  }
  const reload = async (id: string) => {
    await page.reload()
    await open(id)
  }
  const inFrame = async <T>(fn: (win: Window, arg: unknown) => T, arg: unknown = null): Promise<T | null> => {
    const frames = page.locator("section[data-kind='browser'] iframe").filter({ visible: true })
    const frame = await (await frames.first().elementHandle({ timeout: 1000 }).catch(() => null))?.contentFrame()
    if (!frame || frame.url().includes(`:${elsewhere.port}/`)) return null
    return frame
      .evaluate(
        ([source, value]) =>
          document.querySelector("p:not([id])") ? (new Function("win", "arg", `return (${source})(win, arg)`)(window, value) as T) : null,
        [fn.toString(), arg] as const,
      )
      .catch(() => null)
  }
  const shows = async (path: string) => {
    for (let i = 0; i < 200; i++) {
      const here = await inFrame((win) => win.location.pathname + win.location.search)
      if (here?.replace(/^\/__port\/[^/]+/, "") === path) return
      await page.waitForTimeout(50)
    }
    throw new Error(`${name}: the frame never showed ${path}`)
  }
  const top = (sel = "") =>
    inFrame((win, s) => {
      const el = s ? win.document.querySelector(s as string) : win.document.scrollingElement
      return Math.round(el?.scrollTop ?? -1)
    }, sel).then((n) => n ?? -1)
  const scroll = async (to: number, sel = "") => {
    await inFrame(
      (win, a) => {
        const [y, s] = a as [number, string]
        const el = s ? win.document.querySelector(s) : win.document.scrollingElement
        win.dispatchEvent(new Event("wheel"))
        el?.scrollTo({ top: y, behavior: "instant" })
      },
      [to, sel],
    )
    await page.waitForTimeout(150)
    return top(sel)
  }
  const rests = async (want: number, sel = "", ms = 9000) => {
    let now = -1
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) {
      now = await top(sel)
      if (Math.abs(now - want) <= 1) break
    }
    await page.waitForTimeout(700)
    return top(sel)
  }
  const go = async (path: string) => {
    if (viewport === "desktop") {
      const bar = page.locator("input.browser-url").filter({ visible: true })
      await bar.fill(path.startsWith("http") ? path : at(path))
      await bar.press("Enter")
    } else {
      await page.locator("input.browser-url").filter({ visible: true }).fill(path.startsWith("http") ? path : at(path))
      await page.keyboard.press("Enter")
    }
  }
  const shoot = async (what: string) => {
    if (!SHOTS) return
    await mkdir(SHOTS, { recursive: true })
    await page.screenshot({ path: join(SHOTS, `${name.replace(/\W+/g, "-")}-${what}.png`) })
  }

  const step = async (what: string, body: () => Promise<void>) => {
    try {
      await body()
    } catch (err) {
      check(`${name}: ${what}`, false, err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err))
      await shoot(`failed-${what.replace(/\W+/g, "-").slice(0, 40)}`)
    }
  }

  await page.goto(url)
  await open(A).catch(async (err) => {
    await shoot("failed-first-open")
    throw err
  })
  await shows("/long")
  await step("address bar", () => addressBar(page, (what, ok, detail) => check(`${name}: ${what}`, ok, detail), viewport === "phone"))
  await step("long page", async () => {
    check(`${name}: a page opened for the first time starts at the top`, (await top()) === 0)
    const before = await scroll(3210)
    await open(B)
    await shows("/long")
    const other = await scroll(1230)
    await inFrame((win) => Reflect.set(win, "__kept", true))
    await open(A)
    same(`${name}: back on session A`, before, await rests(before))
    if (viewport === "desktop") {
      await open(B)
      await shows("/long")
      check(`${name}: switching sessions does not load the page again`, (await inFrame((win) => Reflect.get(win, "__kept"))) === true)
      await open(A)
    }
    await shoot("long-before")
    await reload(A)
    await shows("/long")
    same(`${name}: long page after a reload`, before, await rests(before))
    await shoot("long-after")
    await open(B)
    await shows("/long")
    same(`${name}: the same address in session B keeps its own place`, other, await rests(other))
    await open(A)
  })
  await step("reload button", async () => {
    const before = await rests(3210)
    await page.locator("button[aria-label='Reload']").filter({ visible: true }).first().click()
    await page.waitForTimeout(300)
    await shows("/long")
    same(`${name}: Browser's own reload button`, before, await rests(before))
  })
  await step("link", async () => {
    await inFrame((win) => (win.document.querySelector("#next") as HTMLElement).click())
    await shows("/next")
    await page.waitForTimeout(300)
    check(`${name}: a followed link starts at the top`, (await top()) === 0, await top())
    const before = await scroll(2222)
    await reload(A)
    await shows("/next")
    same(`${name}: a page reached by a link, after a reload`, before, await rests(before))
    await page.locator("button[aria-label='Back']").filter({ visible: true }).last().click()
    await shows("/long")
    same(`${name}: Browser's Back returns to the first page's place`, 3210, await rests(3210))
  })
  await step("anchor", async () => {
    await inFrame((win) => (win.document.querySelector("#anchor") as HTMLElement).click())
    await page.waitForTimeout(300)
    const anchor = await top()
    await reload(A)
    await shows("/long")
    same(`${name}: an anchor followed in the page, after a reload`, anchor, await rests(anchor))
    const past = await scroll(anchor + 500)
    await reload(A)
    await shows("/long")
    same(`${name}: scrolled on from the anchor, after a reload`, past, await rests(past))
    await go("/other#deep")
    await shows("/other")
    await page.waitForTimeout(800)
    check(`${name}: a typed address with an anchor opens at the anchor`, (await top()) === anchor, await top())
  })
  await step("late page", async () => {
    await go("/late")
    await shows("/late")
    await page.waitForTimeout(4000)
    const before = await scroll(5000)
    await reload(A)
    await shows("/late")
    same(`${name}: a page that grows after loading`, before, await rests(before))
    await reload(A)
    await shows("/late")
    await page.waitForTimeout(1500)
    const mine = await scroll(60)
    await page.waitForTimeout(4000)
    same(`${name}: scrolling during the restore is not undone`, mine, await top())
  })
  await step("images", async () => {
    await go("/images")
    await shows("/images")
    const before = await scroll(1500)
    await reload(A)
    await shows("/images")
    same(`${name}: a page still waiting for an image`, before, await rests(before, "", 2000))
  })
  await step("single-page app", async () => {
    await go("/spa")
    await shows("/spa")
    await inFrame((win) => (win.document.querySelector("#go") as HTMLElement).click())
    await page.evaluate(() => {
      const real = Storage.prototype.setItem
      Reflect.set(window, "__writes", 0)
      Storage.prototype.setItem = function (key, value) {
        Reflect.set(window, "__writes", (Reflect.get(window, "__writes") as number) + 1)
        real.call(this, key, value)
      }
    })
    for (let y = 100; y <= 3000; y += 100) {
      await inFrame((win, to) => {
        win.dispatchEvent(new Event("wheel"))
        win.scrollTo(0, to as number)
      }, y)
      await page.waitForTimeout(16)
    }
    const writes = await page.evaluate(() => Reflect.get(window, "__writes") as number)
    check(`${name}: 30 scroll steps write storage at most twice`, writes <= 2, writes)
    const before = await top()
    await reload(A)
    await shows("/spa?step=2")
    same(`${name}: an address the page pushed itself`, before, await rests(before))
    const bar = page.locator("input.browser-url").filter({ visible: true })
    const says = async (path: string) => {
      for (let i = 0; i < 60 && (await whole(bar, viewport === "phone")).replace(/#.*/, "") !== at(path); i++) await page.waitForTimeout(50)
      return whole(bar, viewport === "phone")
    }
    await inFrame((win) => win.history.pushState(null, "", "/spa?step=3"))
    check(`${name}: the address bar follows a page the app pushed`, (await says("/spa?step=3")) === at("/spa?step=3"), await bar.inputValue())
    await inFrame((win) => win.history.back())
    check(`${name}: and goes back with it`, (await says("/spa?step=2")).startsWith(at("/spa?step=2")), await bar.inputValue())
    await reload(A)
    await shows("/spa?step=2")
    same(`${name}: the page the app went back to, after a reload`, before, await rests(before))
  })
  if (viewport === "phone")
    await step("left as its preview comes back", async () => {
      await go("/spa")
      await shows("/spa")
      await inFrame((win) => (win.document.querySelector("#go") as HTMLElement).click())
      await shows("/spa?step=2")
      await page.addInitScript(() => {
        if (window !== window.top || !sessionStorage.getItem("__leaveAtOnce")) return
        sessionStorage.removeItem("__leaveAtOnce")
        const go = history.go.bind(history)
        const seen = { left: false, asked: 0 }
        Reflect.set(window, "__left", seen)
        history.go = (by) => {
          seen.asked++
          go(by)
        }
        const watch = new MutationObserver(() => {
          const back = [...document.querySelectorAll<HTMLElement>('[data-nav="back"]')].filter((el) => el.getClientRects().length > 0).at(-1)
          if (!back || !document.querySelector("[data-kind='browser'] iframe")) return
          watch.disconnect()
          seen.left = true
          back.click()
        })
        watch.observe(document, { subtree: true, childList: true })
      })
      await page.evaluate(() => sessionStorage.setItem("__leaveAtOnce", "1"))
      await page.reload()
      await page.waitForFunction(() => {
        const seen = Reflect.get(window, "__left") as { left: boolean; asked: number } | undefined
        return seen?.left && seen.asked > 0
      })
      await open(A)
      await shows("/spa?step=2")
      await page.waitForTimeout(1500)
      const bar = page.locator("input.browser-url").filter({ visible: true })
      const reads = async (path: string) => {
        for (let i = 0; i < 60 && (await whole(bar, viewport === "phone")).replace(/#.*/, "") !== at(path); i++) await page.waitForTimeout(50)
        return whole(bar, viewport === "phone")
      }
      await inFrame((win) => win.history.pushState(null, "", "/spa?step=3"))
      await reads("/spa?step=3")
      await inFrame((win) => win.history.back())
      check(`${name}: the app goes back after a reload left as its preview came back`, (await reads("/spa?step=2")).startsWith(at("/spa?step=2")), await bar.inputValue())
    })
  await step("inner container", async () => {
    if (viewport === "desktop") await page.locator("[data-block-tab^='page:'] [role='tab']").nth(1).click()
    else await go("/box")
    await shows("/box")
    const before = await scroll(4321, "main")
    await shoot("box-before")
    await reload(A)
    await shows("/box")
    same(`${name}: a container that scrolls inside the page`, before, await rests(before, "main"))
    await shoot("box-after")
    if (viewport === "desktop") {
      await page.locator("[data-block-tab^='page:'] [role='tab']").nth(0).click()
      await shows("/spa?step=2")
      same(`${name}: the other tab kept its own place`, 3000, await rests(3000))
    }
  })
  await step("storage full", async () => {
    await go("/long")
    await shows("/long")
    check(`${name}: an address typed again starts at the top`, (await rests(0, "", 500)) === 0, await top())
    await page.evaluate(() => {
      const real = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (!key.startsWith("rove.web.")) return real.call(this, key, value)
        throw new DOMException(`full: ${key}`, "QuotaExceededError")
      }
    })
    const moved = await scroll(700)
    await page.waitForTimeout(1500)
    same(`${name}: scrolling with storage full`, moved, await top())
  })
  await step("cross-origin", async () => {
    await reload(A)
    await page.waitForTimeout(500)
    await go("/long?x")
    await shows("/long?x")
    await inFrame((win) => (win.document.querySelector("#out") as HTMLElement).click())
    const bar = page.locator("input.browser-url").filter({ visible: true })
    let there = false
    for (const end = Date.now() + 10_000; !there && Date.now() < end; await page.waitForTimeout(100)) {
      const texts = await Promise.all(page.frames().slice(1).map((f) => f.evaluate(() => document.body?.innerText.slice(0, 9) ?? "").catch(() => "")))
      there = texts.includes("elsewhere") && (await whole(bar, viewport === "phone")).replace(/\/$/, "").endsWith(`:${elsewhere.port}`)
    }
    check(`${name}: a link to another port takes the tab and the address bar along`, there, await bar.inputValue())
  })

  const file = async (what: string, path: string, scroller: string, to: number, source = false) =>
    step(what, async () => {
      await page.evaluate(
        ([id, p, col]) => {
          const all = JSON.parse(localStorage.getItem("rove.web.panels") ?? "{}")
          all[id as string] = { columns: [JSON.parse(col as string)], weights: {} }
          localStorage.setItem("rove.web.panels", JSON.stringify(all)); sessionStorage.removeItem("rove.web.phonePlace")
          return p
        },
        [B, path, JSON.stringify(browserColumn(`file:${path}`))] as const,
      )
      await reload(B)
      if (source) await page.getByRole("button", { name: "source" }).filter({ visible: true }).click()
      const box = page.locator(scroller).filter({ visible: true }).first()
      await box.waitFor()
      const read = () => box.evaluate((el) => Math.round(el.scrollTop)).catch(() => -1)
      await page.waitForTimeout(800)
      await box.evaluate((el) => el.dispatchEvent(new Event("wheel")) && el.scrollTo(0, 0))
      for (let i = 0; i < 60 && (await read()) < to - 1; i++) {
        await box.evaluate((el, y) => el.scrollTo(0, y), to)
        await page.waitForTimeout(100)
      }
      const edited = (await box.locator(".cm-content").count()) > 0
      const before = await read()
      await shoot(`${what.replace(/\W+/g, "-")}-before`)
      await reload(B)
      await box.waitFor()
      for (let i = 0; i < 100 && Math.abs((await read()) - before) > 1; i++) await page.waitForTimeout(50)
      await page.waitForTimeout(700)
      check(`${name}: ${what} reached ${to}`, edited ? before >= to - 1 : Math.abs(before - to) <= 1, before)
      same(`${name}: ${what} after a reload`, before, await read())
      await shoot(`${what.replace(/\W+/g, "-")}-after`)
      const reloaded = page.waitForEvent("load")
      await box.evaluate((el, y) => {
        addEventListener("pagehide", () => sessionStorage.setItem("walk.left", String(Math.round(el.scrollTop))), true)
        el.dispatchEvent(new Event("wheel"))
        el.scrollTo(0, y)
        location.reload()
      }, to - 1000)
      await reloaded
      await open(B)
      await box.waitFor()
      const left = await page.evaluate(() => Number(sessionStorage.getItem("walk.left")))
      for (let i = 0; i < 100 && Math.abs((await read()) - left) > 1; i++) await page.waitForTimeout(50)
      await page.waitForTimeout(700)
      check(`${name}: ${what} was left where it was scrolled to`, Math.abs(left - (to - 1000)) <= (edited ? 100 : 1), left)
      same(`${name}: ${what}, reloaded before the scroll was reported`, left, await read())
    })
  const MD = "section[data-kind='browser'] .overflow-auto"
  const CODE = `section[data-kind='browser'] ${viewport === "phone" ? ".overflow-y-auto" : ".cm-scroller"}`
  await seedFiles(dir)
  await file("long Markdown", "LONG.md", MD, 4000)
  await file("long code file", "long.ts", CODE, 15_000)
  if (viewport === "desktop") await file("Markdown source", "LONG.md", CODE, 3000, true)
  await seedFiles(dir)
  await step("shorter file", async () => {
    await file("code file before it shrinks", "long.ts", CODE, 15_000)
    await writeFile(join(dir, "long.ts"), Array.from({ length: 200 }, (_, i) => `export const v${i} = ${i}`).join("\n"))
    const box = page.locator(CODE).filter({ visible: true }).first()
    let tall = 0
    for (let i = 0; i < 6; i++) {
      await reload(B)
      await box.waitFor()
      await page.waitForTimeout(1500)
      tall = await box.evaluate((el) => el.scrollHeight)
      if (tall <= 6000) break
    }
    check(`${name}: the shorter file is on screen`, tall <= 6000, tall)
    await page.waitForTimeout(700)
    const left = await box.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))
    await shoot("shorter")
    check(`${name}: a file that got shorter stops at its end`, Math.abs(left) <= 1, left)
    if (viewport === "desktop") {
      await box.locator(".cm-content").focus()
      await page.keyboard.press("ControlOrMeta+Home")
      await page.waitForTimeout(700)
      const moved = await box.evaluate((el) => Math.round(el.scrollTop))
      check(`${name}: a key pressed during the restore is not undone`, moved < 100, moved)
    }
    await seedFiles(dir)
  })
  for (const [what, path, sel] of [
    ["HTML file", "page.html", ""],
    ["HTML file with an inner container", "box.html", "main"],
  ] as const)
    await step(what, async () => {
      await page.evaluate(
        ([id, col]) => {
          const all = JSON.parse(localStorage.getItem("rove.web.panels") ?? "{}")
          all[id as string] = { columns: [JSON.parse(col as string)], weights: {} }
          localStorage.setItem("rove.web.panels", JSON.stringify(all)); sessionStorage.removeItem("rove.web.phonePlace")
        },
        [B, JSON.stringify(browserColumn(`file:${path}`))] as const,
      )
      const inner = async () => {
        for (let i = 0; i < 100; i++) {
          for (const frame of page.frames())
            if (frame.url() === "about:srcdoc" && (await frame.locator("p").count().catch(() => 0)) > 100) return frame
          await page.waitForTimeout(100)
        }
        throw new Error("the file never showed")
      }
      const read = async () =>
        (await inner()).evaluate((s) => Math.round((s ? document.querySelector(s) : document.scrollingElement)?.scrollTop ?? -1), sel)
      await reload(B)
      await (await inner()).evaluate((s) => {
        window.dispatchEvent(new Event("wheel"))
        ;(s ? document.querySelector(s) : document.scrollingElement)?.scrollTo({ top: 2500, behavior: "instant" })
      }, sel)
      const appHasThePlace = () =>
        page.waitForFunction(
          (file) =>
            Object.entries(JSON.parse(localStorage.getItem("rove.web.filePlaces") ?? "{}") as Record<string, object>).some(
              ([key, place]) => key.endsWith(file) && Object.values(place).some(([top]) => top === 2500),
            ),
          `\0${path}`,
        )
      await appHasThePlace()
      const before = await read()
      await reload(B)
      for (let i = 0; i < 60 && (await read()) !== before; i++) await page.waitForTimeout(50)
      await page.waitForTimeout(700)
      same(`${name}: ${what} after a reload`, before, await read())
    })
  await step("file list", async () => {
    await page.evaluate((id) => {
      const all = JSON.parse(localStorage.getItem("rove.web.panels") ?? "{}")
      all[id] = { columns: [{ kind: "files" }], weights: {} }
      localStorage.setItem("rove.web.panels", JSON.stringify(all)); sessionStorage.removeItem("rove.web.phonePlace")
      localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: "files" }))
    }, B)
    const row = page.locator("section[data-kind='files'] [data-row][title^='many/']")
    const openList = async () => {
      await page.reload()
      if (viewport === "phone") {
        const at = page.locator(`[data-row='${B}']`).filter({ visible: true }).first()
        await at.or(row.first()).first().waitFor()
        if (await at.isVisible()) await at.click()
      } else await page.locator(`[data-rail-body] [data-row='${B}']`).click()
      await row.first().waitFor()
    }
    await openList()
    if ((await row.count()) < 100) await row.first().click()
    await page.waitForFunction(() => document.querySelectorAll("section[data-kind='files'] [data-row]").length > 100)
    const read = () => row.first().evaluate((el) => Math.round(el.closest(".overflow-y-auto")?.scrollTop ?? -1))
    await row.first().evaluate((el) => {
      el.dispatchEvent(new Event("wheel"))
      el.closest(".overflow-y-auto")?.scrollTo(0, 1111)
    })
    await page.waitForTimeout(200)
    const before = await read()
    await openList()
    await page.waitForTimeout(1200)
    same(`${name}: the file list and its open folder after a reload`, before, await read())
    await shoot("files-after")
  })
  check(`${name}: no page errors`, errors.length === 0, errors.slice(0, 3))
  await context.close()
}

try {
  const roveDir = join(REPO, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  home = await seedHome("full", root, roveDir, version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const idOf = (title: string) => tasks.find((t) => t.title === title)?.id as string
  const [A, B] = [idOf("Fix login redirect loop"), idOf("Dark mode for settings page")]
  const dir = await worktree(home, B)
  await seedFiles(dir)
  bridge = await startBridge(home)
  const from = new URL(bridge.url)
  hop = hopFrom(Number(from.port))
  const port = await new Promise<number>((done) =>
    hop?.listen(0, "127.0.0.1", () => done((hop?.address() as { port: number }).port)),
  )
  const token = (await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()
  const url = `http://localhost:${port}/#token=${token}`
  browser = await (process.env.ROVE_WALK_BROWSER === "webkit" ? webkit : chromium).launch()
  const looks = [["desktop", "nothing"], ["phone", "nothing"], ["desktop", "service worker"], ["desktop", "Navigation API"]] as const
  const chosen = matching(looks, only, ([viewport, lacks], only) => `${viewport}${lacks === "nothing" ? "" : lacks === "service worker" ? "-nosw" : "-nonav"}` === only)
  plan(chosen.length)
  for (const [viewport, lacks] of chosen) {
    await run(viewport, lacks, url, A, B, dir)
    done()
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close()
  hop?.close()
  if (bridge) await stopBridge(bridge)
  if (home) stopHome(home)
  site.stop(true)
  elsewhere.stop(true)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("browser place: all steps passed")
process.exit(0)
