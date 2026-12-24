import { mkdtempSync, writeFileSync } from "node:fs"
import { copyFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browser, type Page, chromium, webkit } from "@playwright/test"
import { MediaLinks } from "../../rove-bridge/src/transport/media.ts"
import { serveWebFile } from "../../rove-bridge/src/transport/web-static.ts"
import { readFilePart } from "../../rove-client/src/worktree/file-part.ts"
import { keepBlobs } from "./combined/blobs.ts"
import { checklist } from "./frame-strangers.ts"
import { openWebSite } from "./web-site.ts"

const SHOTS = process.env.ROVE_MEDIA_SHOTS
const PART = 16 * 1024
const { failures, expect } = checklist("media")

const files = mkdtempSync(join(tmpdir(), "rove-media-"))
await copyFile(join(import.meta.dirname, "fixtures/clip.webm"), join(files, "clip.webm"))
writeFileSync(join(files, "broken.mp4"), "this is not a recording")
writeFileSync(join(files, "tone.wav"), tone(12))

function tone(seconds: number): Buffer {
  const rate = 8_000
  const data = Buffer.from(Array.from({ length: rate * seconds }, (_, i) => 128 + 40 * Math.sin(i / 3)))
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write("data", 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

let biggest = 0
const links = new MediaLinks()
const real = new Map<string, string>()
for (const name of ["clip.webm", "tone.wav", "broken.mp4"]) {
  const read = async (offset: number, length: number) => {
    const part = await readFilePart(files, name, offset, Math.min(length, PART))
    biggest = Math.max(biggest, Buffer.from(part.base64, "base64").length)
    return part
  }
  real.set(`/media/${name}`, (await links.open("walk", "t", name, read)).url)
}

interface Served {
  readonly file: string
  readonly range: string | null
  readonly status: number
}
let served: Served[] = []

const shell = await Bun.file(join(import.meta.dirname, "../../rove-web/scripts/build-relay-shell.ts")).text()
const relayMediaPolicy = /"(media-src [^"]+)"/.exec(shell)?.[1]
if (!relayMediaPolicy) throw new Error("the relay page has no media-src")

const site = await openWebSite()
const root = site.dir ?? ""
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (req) => {
    const url = new URL(req.url)
    const media = real.get(url.pathname)
    if (media) {
      const reply = (await links.serve(new Request(new URL(media, url), req))) ?? new Response("", { status: 404 })
      served.push({ file: url.pathname, range: req.headers.get("range"), status: reply.status })
      return reply
    }
    const page = (await serveWebFile({ root }, req)) ?? new Response("", { status: 404 })
    if (url.pathname === "/demo.html" && !url.searchParams.has("direct")) {
      const policy = page.headers.get("content-security-policy")?.replace(/; media-src [^;]*/, "")
      page.headers.set("content-security-policy", `${policy}; ${relayMediaPolicy}`)
    }
    return page
  },
})
const origin = server.url.origin

async function open(
  browser: Browser,
  name: string,
  opts: { phone?: boolean; direct?: boolean; dark?: boolean; path?: string },
) {
  const { phone = false, direct = true, dark = false, path = "demo.html?bots&long=3&media" } = opts
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    isMobile: phone,
    colorScheme: dark ? "dark" : "light",
  })
  if (phone)
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (query) => real(query.includes("pointer: coarse") ? "all" : query)
    })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  await keepBlobs(page)
  served = []
  const media = served
  const blocked: string[] = []
  const outside: string[] = []
  page.on("console", (msg) => /Content.Security.Policy/i.test(msg.text()) && blocked.push(msg.text()))
  await page.route("https://media.test/**", async (route) => {
    outside.push(route.request().url())
    await route.fulfill({ path: join(files, "clip.webm"), contentType: "video/webm" })
  })
  await page.goto(`${origin}/${path}${direct ? "&direct" : ""}`)
  if (path.includes("long=")) {
    await page.getByText("Yuzu").first().click()
    await page.getByText("Turn 3 done").waitFor()
  }
  return { name, page, media, blocked, outside }
}

const said = (all: Served[]): string => all.map((one) => `${one.file} ${one.range} ${one.status}`).join(", ")

const within = <T>(what: string, work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} took over 15 s`)), 15_000).unref()),
  ])

const known = (page: Page, tag: string) =>
  within(
    "reading the length",
    page
      .locator(tag)
      .first()
      .evaluate(
        (el: HTMLMediaElement) =>
          new Promise<number>((resolve) => {
            if (el.readyState > 0) resolve(el.duration)
            else el.addEventListener("loadedmetadata", () => resolve(el.duration), { once: true })
          }),
      ),
  )

const playFrom = (page: Page, tag: string, at: number) =>
  within(
    "playing",
    page
      .locator(tag)
      .first()
      .evaluate(async (el: HTMLMediaElement, to) => {
        el.scrollIntoView({ block: "center" })
        el.muted = true
        await el.play()
        el.currentTime = to
        await new Promise((done) => el.addEventListener("seeked", done, { once: true }))
        const from = el.currentTime
        while (el.currentTime < from + 0.3) await new Promise((next) => setTimeout(next, 50))
        el.pause()
        return el.currentTime
      }, at),
  )

async function renewed(page: Page, tag: string, playing: boolean) {
  const old = page.locator(tag).first()
  await old.evaluate(async (el: HTMLMediaElement, on) => {
    const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
    demo.put("media.open", { url: "/media/clip.webm?again", size: 1 })
    el.volume = 0.5
    if (on) void el.play().catch(() => undefined)
    el.dispatchEvent(new Event("error"))
  }, playing)
  const next = page.locator('video[src$="?again"]').first()
  await next.waitFor()
  return within(
    "going on after a new link",
    next.evaluate(async (el: HTMLMediaElement, on) => {
      if (!on) await el.play()
      for (let i = 0; i < 50 && (el.paused || el.currentTime < 1); i++) await new Promise((go) => setTimeout(go, 100))
      return { at: el.currentTime, playing: !el.paused, muted: el.muted, volume: el.volume }
    }, playing),
  )
}

async function shoot(page: Page, name: string) {
  await page.waitForTimeout(400)
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((one) => one.playState !== "running" || one.effect?.getTiming().iterations === Number.POSITIVE_INFINITY),
  )
  await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

async function desktop(browser: Browser, engine: string) {
  const { page, media, blocked, outside } = await open(browser, engine, { dark: true })
  const clip = page.locator('[data-media="ready"] video').first()
  await clip.waitFor()
  const seconds = await known(page, '[data-media="ready"] video')
  expect(
    Math.round(seconds) === 12,
    `${engine}: a recording in a chat shows a player that knows its length (${seconds})`,
  )
  const at = await playFrom(page, '[data-media="ready"] video', 8)
  expect(at > 8 && at < 10, `${engine}: it plays from where you drag it to (${at.toFixed(1)}s)`)
  const sound = await known(page, "audio")
  expect(Math.round(sound) === 12, `${engine}: a sound shows its length (${sound})`)
  expect(
    biggest <= PART && media.length > 0 && media.every((res) => res.status === 206 || res.status === 200),
    `${engine}: it is read in parts (${media.length} answers) of ${PART / 1024} KB at most (${biggest}) ${said(media)}`,
  )
  await page.getByText("This browser can’t play the file.").waitFor()
  expect(
    (await page.locator("a[download='broken.mp4']").count()) === 1,
    `${engine}: a file it cannot play can be downloaded`,
  )
  expect(
    (await page.locator("[data-media]").count()) === 3 && (await page.getByText("gone.mp4").count()) === 1,
    `${engine}: a file that is gone stays a link`,
  )
  expect(
    outside.length === 0 && (await page.locator('a[href="https://media.test/intro.webm"]').count()) === 1,
    `${engine}: an outside recording stays a link`,
  )
  if (SHOTS && engine === "chromium") {
    await page.mouse.move(800, 20)
    await shoot(page, "media-desktop-dark")
  }
  expect(blocked.length === 0, `${engine}: the page policy allows all of it (${blocked[0] ?? ""})`)
  await page.context().close()
}

async function phone(browser: Browser, engine: string) {
  const { page, media, outside } = await open(browser, engine, { phone: true })
  await page.locator('[data-media="ready"] video').first().waitFor()
  await page.waitForTimeout(800)
  expect(media.length + outside.length === 0, `${engine}, phone: nothing is downloaded until you play ${said(media)}`)
  const wide = await page
    .locator("[data-media] video, [data-media] audio")
    .evaluateAll((all) => all.some((el) => el.getBoundingClientRect().right > innerWidth))
  expect(!wide, `${engine}, phone: players fit the column`)
  await playFrom(page, '[data-media="ready"] video', 4)
  expect(media.length > 0, `${engine}, phone: it plays when asked`)
  const kept = await renewed(page, '[data-media="ready"] video', false)
  expect(
    kept.at > 4 && kept.playing && kept.muted,
    `${engine}, phone: after a new link it goes on from the same second, still muted (${JSON.stringify(kept)})`,
  )
  if (SHOTS && engine === "chromium") {
    await page.locator('[data-media="ready"] video').first().scrollIntoViewIfNeeded()
    await shoot(page, "media-phone-light")
  }
  await page.context().close()
}

async function relay(browser: Browser, engine: string) {
  const { page, media } = await open(browser, engine, { direct: false, phone: true })
  const load = page.getByRole("button", { name: /Load and play \(33\.2 MB\)/ }).first()
  await load.waitFor()
  await page.waitForTimeout(500)
  expect(media.length === 0, `${engine}, relay: nothing is loaded before you ask`)
  if (SHOTS && engine === "chromium") await shoot(page, "media-relay-phone")
  const whole = await Bun.file(join(files, "clip.webm")).bytes()
  await page.evaluate((base64) => {
    const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
    demo.put("file.part", { mime: "video/webm", size: atob(base64).length, offset: 0, version: "1", base64 })
  }, Buffer.from(whole).toString("base64"))
  await load.click()
  await page.locator('video[src^="blob:"]').waitFor()
  const at = await playFrom(page, 'video[src^="blob:"]', 6)
  expect(at > 6, `${engine}, relay: one press loads it and it plays (${at.toFixed(1)}s)`)
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
    demo.put("file.part", { mime: "video/mp4", size: 3, offset: 0, version: "1", base64: btoa("bad") })
  })
  await page
    .getByRole("button", { name: /Load and play/ })
    .last()
    .click()
  const save = page.locator("a[download='broken.mp4']")
  const saving = page.waitForEvent("download")
  await save.click()
  const path = await (await saving).path()
  expect((await Bun.file(path).text()) === "bad", `${engine}, relay: what cannot be played can still be saved`)
  await page.context().close()
}

async function file(browser: Browser, engine: string) {
  const { page } = await open(browser, engine, { path: "demo.html?bots" })
  await page.route(`${origin}/media/old.webm`, async (route) => {
    await page.evaluate(() => {
      const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
      demo.put("media.open", { url: "/media/clip.webm", size: 1 })
    })
    await route.fulfill({ status: 404 })
  })
  await page.getByText("Retry failed charges").first().click()
  await page.evaluate(() => {
    const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
    demo.put("files.list", { files: ["docs/clip.webm"], truncated: false })
    demo.put("media.open", { url: "/media/old.webm", size: 1 })
  })
  await page.getByRole("button", { name: "Files", exact: true }).first().click()
  const row = page.getByText("clip.webm").first()
  if (!(await row.isVisible().catch(() => false))) await page.getByText("docs", { exact: true }).first().click()
  await row.click()
  await page.locator('video[src$="/media/clip.webm"]').waitFor()
  expect(
    Math.round(await known(page, "video")) === 12,
    `${engine}: a recording opens from Files, and an ended link is renewed`,
  )
  expect((await page.getByRole("button", { name: "Source" }).count()) === 0, `${engine}: it offers no text view`)
  if (SHOTS && engine === "chromium") await shoot(page, "media-file")
  await playFrom(page, "video", 5)
  const reload = page.getByRole("button", { name: "Reload", exact: true }).first()
  await reload.evaluate((button: HTMLElement) => {
    const el = document.querySelector("video")
    if (!el) return
    el.dataset.before = ""
    void el.play().catch(() => undefined)
    button.click()
  })
  await page.locator("video:not([data-before])").waitFor()
  const again = await page.locator("video").evaluate(async (el: HTMLMediaElement) => {
    const on = () => el.currentTime > 5 && !el.paused
    for (let i = 0; i < 100 && !on(); i++) await new Promise((next) => setTimeout(next, 100))
    const { currentTime: at, paused, muted, autoplay, readyState } = el
    return { on: on(), at, paused, muted, autoplay, readyState }
  })
  expect(again.on, `${engine}: Reload goes on from the same second (${JSON.stringify(again)})`)
  const kept = await renewed(page, "video", true)
  expect(
    kept.at > 5 && kept.playing && kept.muted && kept.volume === 0.5,
    `${engine}: a new link while it plays goes on from the same second, still muted (${JSON.stringify(kept)})`,
  )
  await page.context().close()
}

async function relayFile(browser: Browser, engine: string) {
  const { page } = await open(browser, engine, { path: "demo.html?bots", direct: false })
  const part = (version: string, base64: string) =>
    page.evaluate(
      ([version, base64]) => {
        const demo = Reflect.get(window, "__roveDemo") as { put(op: string, reply: unknown): void }
        const size = atob(base64 as string).length
        demo.put("files.list", { files: ["docs/clip.webm"], truncated: false })
        demo.put("media.open", { url: "/media/clip.webm", size, version })
        demo.put("file.part", { mime: "video/webm", size, offset: 0, version, base64 })
      },
      [version, base64],
    )
  const whole = Buffer.from(await Bun.file(join(files, "clip.webm")).bytes()).toString("base64")
  await page.getByText("Retry failed charges").first().click()
  await part("1", whole)
  await page.getByRole("button", { name: "Files", exact: true }).first().click()
  const row = page.getByText("clip.webm").first()
  if (!(await row.isVisible().catch(() => false))) await page.getByText("docs", { exact: true }).first().click()
  await row.click()
  await page.getByRole("button", { name: /Load and play/ }).click()
  await page.locator('video[src^="blob:"]').waitFor()
  await playFrom(page, "video", 4)
  await page.locator("video").evaluate((el: HTMLMediaElement) => {
    el.dataset.before = ""
  })
  const next = Buffer.concat([Buffer.from(whole, "base64"), Buffer.from([0xec, 0x81, 0])])
  await part("2", next.toString("base64"))
  await page.waitForTimeout(6_000)
  const same = await page.locator("video[data-before]").count()
  expect(same === 1, `${engine}, relay: a recording you loaded stays when the file changes`)
  const reload = page.getByRole("button", { name: "Reload", exact: true }).first()
  await reload.click()
  await page.getByRole("button", { name: /Load and play/ }).click()
  await page.locator('video[src^="blob:"]').waitFor()
  const loaded = await page.locator("video").evaluate((el: HTMLMediaElement) => Reflect.get(window, "blobOf")(el.src).size as number)
  expect(loaded === next.length, `${engine}, relay: Reload offers the new one`)
  await page.context().close()
}

const engines = process.argv.includes("webkit") ? [chromium, webkit] : [chromium]
for (const engine of engines) {
  const browser = await engine.launch()
  try {
    for (const walk of [desktop, phone, relay, file, relayFile])
      await walk(browser, engine.name()).catch(async (err) => {
        const at = `${engine.name()}-${walk.name}`
        console.log(`[state] ${new Date().toISOString()} ${at}: ${String(err).slice(0, 600)}`)
        console.log(`[state] browser connected: ${browser.isConnected()}`)
        console.log(await new Response(Bun.spawn(["ps", "-eo", "pid,ppid,stat,wchan:30,etimes,pcpu,rss,comm"]).stdout).text())
        for (const [i, page] of browser.contexts().flatMap((one) => one.pages()).entries()) {
          const alive = await within("asking the page", page.evaluate(() => document.readyState)).catch(String)
          console.log(`[state] page ${i} ${new URL(page.url()).pathname} closed: ${page.isClosed()} answers: ${alive}`)
          await page.screenshot({ path: `${process.env.ROVE_DOCS_SHOTS}/failed-${at}-${i}.png`, timeout: 8000 }).catch((no) =>
            console.log(`[state] no picture: ${String(no).split("\n")[0]}`),
          )
        }
        expect(false, `${engine.name()}, ${walk.name}: ${String(err).split("\n")[0]}`)
      })
  } finally {
    await browser.close()
  }
}
await server.stop(true)
site.close()
if (failures.length) process.exit(1)
