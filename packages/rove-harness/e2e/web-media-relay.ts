import { copyFileSync, mkdirSync, truncateSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, type Frame, type Page, chromium, webkit } from "@playwright/test"
import { TASK, openFileHome, openSession, showFiles } from "./data-files/file-home.ts"
import { tone } from "./fixtures/tone.ts"
import { cutOff, rationed } from "./media-relay/budget.ts"
import { FRAME, disguised, notified, previewKept, rewritten, takenOver } from "./media-relay/guards.ts"
import { openFile, openRelay } from "./media-relay/relay.ts"
import { step } from "./steps.ts"

const { values: flags } = parseArgs({
  args: process.argv.slice(2),
  options: {
    old: { type: "string" },
    engine: { type: "string", default: "chromium" },
    out: { type: "string", default: resolve(import.meta.dirname, "../../../.scratch/web-media-relay") },
  },
})
const NEW = resolve(import.meta.dirname, "../../..")
const out = resolve(flags.out as string)
mkdirSync(out, { recursive: true })
const LONG = tone(1800)

const failures: string[] = []
const check = (ok: boolean, what: string) => {
  step()
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`)
  if (!ok) failures.push(what)
}

const seed = (repo: string) => {
  mkdirSync(join(repo, "data"), { recursive: true })
  writeFileSync(join(repo, "data", "long.wav"), LONG)
  writeFileSync(join(repo, "data", "broken.webm"), "not a video")
  writeFileSync(join(repo, "data", "big.wav"), LONG.subarray(0, 1_000_000))
  truncateSync(join(repo, "data", "big.wav"), 150 * 1024 ** 2)
  writeFileSync(join(repo, "data", "page.webm"), "<!doctype html><script>document.title = 'ran'</script>")
  copyFileSync(join(import.meta.dirname, "fixtures/clip.webm"), join(repo, "data", "clip.webm"))
}

const playFrom = (at: Page | Frame, tag: string, to: number) => {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("playing took over 60 s")), 60_000).unref())
  const playing = at
    .locator(tag)
    .first()
    .evaluate(async (el: HTMLMediaElement, to) => {
      el.muted = true
      await el.play()
      el.currentTime = to
      await new Promise((done) => el.addEventListener("seeked", done, { once: true }))
      for (let i = 0; i < 200 && el.currentTime < to + 0.3; i++) await new Promise((next) => setTimeout(next, 50))
      el.pause()
      return { at: el.currentTime, length: Math.round(el.duration), wide: (el as HTMLVideoElement).videoWidth ?? 0 }
    }, to)
  return Promise.race([playing, late])
}

async function walk(browser: Browser, what: string, url: string, streams: boolean, phone: boolean): Promise<void> {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: phone,
    isMobile: phone,
  })
  await context.addInitScript(showFiles, TASK)
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  let bytes = 0
  const blocked: string[] = []
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      bytes += payload.length
    }),
  )
  page.on("console", (msg) => /Content.Security.Policy/i.test(msg.text()) && blocked.push(msg.text()))
  try {
    await openSession(page, url)
    const before = bytes
    await openFile(page, "long.wav", phone)
    if (streams) {
      const held = await page.locator('iframe[src="/relay-media/frame"]').first().elementHandle()
      const frame = await held?.contentFrame()
      if (!frame) throw new Error("the player has no frame")
      const edge = await held?.evaluate((el) => getComputedStyle(el).borderTopWidth)
      check(edge === "0px", `${what}: the frame draws no edge of its own (${edge})`)
      await frame.locator("audio").waitFor()
      const { at, length } = await playFrom(frame, "audio", 1500)
      check(at > 1500 && length === 1800, `${what}: plays from the 25th minute without a download (${at.toFixed(1)}s)`)
      const read = bytes - before
      check(
        read < LONG.length / 2,
        `${what}: read ${(read / 1e6).toFixed(1)} MB of ${(LONG.length / 1e6).toFixed(1)} MB`,
      )
      await page.screenshot({ path: join(out, `${phone ? "phone" : "desktop"}-sound.png`) })
      const load = page.getByRole("button", { name: /Load and play/ })
      for (let i = 0; i < 5 && !(await load.isVisible()); i++) {
        await page.frameLocator(FRAME).locator("audio").dispatchEvent("error")
        await page.waitForTimeout(500)
      }
      await load.click()
      const whole = await page.locator('audio[src^="blob:"]').elementHandle()
      const kept = await whole?.evaluate(async (el) => {
        const media = el as HTMLMediaElement
        for (let i = 0; i < 100 && media.currentTime < 1500; i++) await new Promise((next) => setTimeout(next, 100))
        return [media.currentTime, media.muted] as const
      })
      check(
        !!kept && kept[0] >= 1500 && kept[1],
        `${what}: the whole file goes on from the same second, muted (${kept})`,
      )
      await openFile(page, "clip.webm", phone)
      await page.waitForFunction(() =>
        [...document.querySelectorAll("iframe")].some((el) => el.contentDocument?.querySelector("video")),
      )
      const video = page.frames().find((one) => one.url().endsWith("/relay-media/frame") && one !== frame)
      const shown = await playFrom(video ?? frame, "video", 6)
      check(shown.at > 6 && shown.wide > 0, `${what}: a video shows its picture (${shown.wide} px wide)`)
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(out, `${phone ? "phone" : "desktop"}-video.png`) })
      if (!phone) {
        await openFile(page, "broken.webm", phone)
        await page.getByRole("button", { name: /Load and play/ }).click()
        await page.getByText("This browser can’t play the file.").waitFor()
        check(true, `${what}: a file that does not stream offers the download, then says it cannot be played`)
      }
    } else {
      const load = page.getByRole("button", { name: /Load and play \(13\.7 MB\)/ })
      await load.waitFor()
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(out, `${phone ? "phone" : "desktop"}-before.png`) })
      await load.click()
      await page.locator('audio[src^="blob:"]').waitFor()
      const { at, length } = await playFrom(page, "audio", 1500)
      check(at > 1500 && length === 1800, `${what}: falls back to loading the file first, and plays`)
    }
    check(blocked.length === 0, `${what}: the page policy allows all of it ${blocked[0] ?? ""}`)
  } catch (err) {
    check(false, `${what}: ${String(err).slice(0, 500)}`)
    await page.screenshot({ path: join(out, "stuck.png") }).catch(() => {})
  }
  await context.close()
}

async function guard(): Promise<void> {
  const home = (relay: string, log: string, sentToday?: number) =>
    openFileHome({ port: String(port++), log: join(out, `${log}.log`), seed, relay, other: true, sentToday })
  const closing: (() => Promise<void>)[] = []
  try {
    const relay = await openRelay(NEW, port++, out)
    closing.push(relay.close)
    const one = await home(relay.origin, "bridge-one")
    closing.push(one.close)
    const two = await home(relay.origin, "bridge-two")
    closing.push(two.close)
    const chromiumOnly = flags.engine === "chromium" ? [notified] : []
    for (const run of [disguised, previewKept, rewritten, ...chromiumOnly])
      await run(browser, one.url, two.url, one.repo).then(
        (said) => check(!said.wrong, `${flags.engine}: ${said.what}${said.wrong ? ` (${said.wrong})` : ""}`),
        (err) => check(false, `${flags.engine}, ${run.name}: ${String(err).slice(0, 500)}`),
      )
    const nearly = await home(relay.origin, "bridge-nearly", 1024 ** 3 - 4 * 1024 ** 2)
    closing.push(nearly.close)
    for (const said of [...(await rationed(browser, nearly.url, out)), ...(await cutOff(browser, one.url, out))])
      check(!said.wrong, `${flags.engine}: ${said.what}${said.wrong ? ` (${said.wrong})` : ""}`)
    if (!flags.old) return
    const said = await takenOver(browser, resolve(flags.old), port++, out, (origin) => home(origin, "bridge-deploy"))
    check(!said.wrong, `${flags.engine}: ${said.what}${said.wrong ? ` (${said.wrong})` : ""}`)
  } catch (err) {
    check(false, `${flags.engine}, guards: ${String(err).slice(0, 500)}`)
  } finally {
    for (const close of closing.reverse()) await close()
  }
}

const sides = flags.old ? [NEW, resolve(flags.old)] : [NEW]
const name = (checkout: string) => (checkout === NEW ? "new" : "old")
const browser = await (flags.engine === "webkit" ? webkit : chromium).launch()
let port = 8790
try {
  for (const shell of sides) {
    const relay = await openRelay(shell, port++, out)
    try {
      for (const rove of sides) {
        const home = await openFileHome({
          port: String(port++),
          log: join(out, `bridge-${name(shell)}-${name(rove)}.log`),
          seed,
          rove: join(rove, "packages/rove"),
          relay: relay.origin,
        })
        const both = shell === NEW && rove === NEW
        const what = `${flags.engine}, ${name(shell)} relay, ${name(rove)} bridge`
        try {
          for (const phone of [false, true])
            await walk(browser, `${what}${phone ? ", phone" : ""}`, home.url, both, phone)
        } finally {
          await home.close()
        }
      }
    } finally {
      await relay.close()
    }
  }
  await guard()
} finally {
  await browser.close()
}
console.log(failures.length ? `${failures.length} failed` : "all passed")
process.exit(failures.length ? 1 : 0)
