import { createHash } from "node:crypto"
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import {
  type Browser,
  type BrowserContext,
  type BrowserType,
  chromium,
  type Page,
  webkit,
} from "@playwright/test"
import { claim, PREFIX, release, sweepStale, within } from "./away/cleanup.ts"
import { type AwayHome, seedAway, stopHome } from "./away/fixture.ts"
import { attachFaults, chatFirst, visibilitySwitch } from "./attach/faults.ts"
import { hop, type Hop } from "./attach/proxy.ts"
import { matching, step } from "./steps.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const TITLE = "Page the audit log"
const PART_BYTES = 1024 * 1024
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"
const KINDS: readonly (readonly [string, BrowserType])[] = [
  ["chromium", chromium],
  ["webkit", webkit],
]
const OUTAGE_MS = Number(process.env.ROVE_ATTACH_OUTAGE_MS ?? "60000")
const failures: string[] = []

function check(what: string, ok: boolean, detail = ""): void {
  step()
  console.log(`${ok ? "✓" : "✗"} ${what}${detail ? `: ${detail}` : ""}`)
  if (!ok) failures.push(what)
}

const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")

function demoBytes(size: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(size)
  const block = 64 * 1024
  for (let at = 0; at < size; at += block) {
    for (let i = 0; i < Math.min(block, size - at); i++) bytes[at + i] = (seed * 31 + (at + i) * 17) & 0xff
  }
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return bytes
}

interface Stats {
  readonly parts: readonly { readonly id: number; readonly offset: number; readonly done: boolean; readonly upload: string | null }[]
  readonly corrupted: number
  readonly dropped: number
  readonly replies: number
}

async function faults(page: Page, patch: Record<string, unknown> = {}, reset = true): Promise<Stats | null> {
  const seen = await page.evaluate(
    ({ patch, reset }) => {
      const state = Reflect.get(window, "__attachFaults")
      if (!state || typeof state !== "object") return null
      for (const [key, value] of Object.entries(patch)) Reflect.set(state, key, value)
      const stats = Reflect.get(state, "stats")
      if (!reset || !stats || typeof stats !== "object") return stats
      Reflect.set(stats, "parts", [])
      Reflect.set(stats, "corrupted", 0)
      Reflect.set(stats, "dropped", 0)
      Reflect.set(stats, "replies", 0)
      if (!Object.hasOwn(patch, "failPart")) Reflect.set(state, "failPart", null)
      return stats
    },
    { patch, reset },
  )
  const stats = seen as Stats | null
  return stats && typeof stats === "object" && Array.isArray(stats.parts) ? stats : null
}

const pageUrl = (bridge: Bridge, h: Hop) => bridge.url.replace(/:\d+(?=\/)/, `:${h.port}`)

async function open(browser: Browser, w: AwayHome, url: string): Promise<{ context: BrowserContext; page: Page }> {
  const mobile = browser.browserType().name() === "chromium"
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: mobile ? true : undefined,
    deviceScaleFactor: 2,
    userAgent: IPHONE_SAFARI,
    locale: "en-US",
  })
  await context.addInitScript(chatFirst, [...w.chats.values()].map((c) => c.taskId))
  await context.addInitScript(visibilitySwitch)
  await context.addInitScript(attachFaults)
  const page = await context.newPage()
  page.setDefaultTimeout(60_000)
  const notes: string[] = []
  page.on("pageerror", (err) => notes.push(`pageerror ${err.message}`))
  page.on("console", (msg) => notes.push(`console ${msg.type()} ${msg.text().slice(0, 200)}`))
  page.on("requestfailed", (req) => notes.push(`failed ${req.url()} ${req.failure()?.errorText}`))
  const response = await page.goto(url, { timeout: 60_000 })
  notes.push(`goto ${response?.status()} ${page.url()}`)
  try {
    await page.getByRole("button", { name: TITLE }).filter({ visible: true }).first().click()
    await page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).last().waitFor()
  } catch (err) {
    console.log(
      "open failed:",
      url,
      (await page.locator("body").innerText().catch(() => "")).slice(0, 600),
      JSON.stringify(notes.slice(-20)),
      (await page.content().catch(() => "")).length,
    )
    throw err
  }
  return { context, page }
}

async function attach(page: Page, path: string): Promise<void> {
  const direct = page.locator('[data-tp-part="composer-attach"] input[type="file"]')
  if ((await direct.count()) > 0) {
    await direct.first().setInputFiles(path)
    return
  }
  await page.locator('[data-tp-part="composer-attach"]').filter({ visible: true }).last().click()
  await page.locator('[data-attach-action="photos"] input[type="file"]').setInputFiles(path)
}

const status = (page: Page, state: string) =>
  page.locator(`[data-attachment-status] [data-attachment-state="${state}"]`).first()

async function clearAttachments(page: Page): Promise<void> {
  await faults(page, { slowSendMs: 0, slowReplyMs: 0, dropDoneReply: false, corruptDone: "never" })
  for (;;) {
    const remove = page.locator('[data-field="attachments"] button').filter({ visible: true })
    if ((await remove.count()) === 0) break
    await remove.last().click()
  }
}

async function idbPendingCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("rove-attachments")
        open.onerror = () => resolve(0)
        open.onsuccess = () => {
          const db = open.result
          if (!db.objectStoreNames.contains("pending-files")) {
            db.close()
            resolve(0)
            return
          }
          const keys = db.transaction("pending-files", "readonly").objectStore("pending-files").getAllKeys()
          keys.onsuccess = () => {
            db.close()
            resolve(keys.result.filter((key) => !String(key).includes("#")).length)
          }
          keys.onerror = () => {
            db.close()
            resolve(0)
          }
        }
      }),
  )
}

async function waitNoPending(page: Page, ms = 10_000): Promise<boolean> {
  for (let t = 0; t < ms / 100; t++) {
    if ((await idbPendingCount(page)) === 0) return true
    await Bun.sleep(100)
  }
  return false
}

async function stored(home: AwayHome): Promise<readonly string[]> {
  try {
    return (await readdir(join(home.home.home, ".rove", "attachments"))).filter((name) => name.startsWith("attach-"))
  } catch {
    return []
  }
}

async function waitFresh(home: AwayHome, before: readonly string[], ms = 30_000): Promise<boolean> {
  for (let t = 0; t < ms / 100; t++) {
    if ((await stored(home)).length > before.length) return true
    await Bun.sleep(100)
  }
  return false
}

async function confirmStored(home: AwayHome, before: readonly string[], expected: string, what: string): Promise<boolean> {
  const fresh = (await stored(home)).filter((name) => !before.includes(name))
  if (fresh.length !== 1) {
    check(`${what}: exactly one new file is stored`, false, `saw ${fresh.join(", ") || "none"}`)
    return false
  }
  const got = await readFile(join(home.home.home, ".rove", "attachments", fresh[0]!))
  const same = sha(got) === expected
  check(`${what}: the stored file matches the picked bytes`, same, `${fresh[0]} ${got.length} bytes`)
  return same
}

async function walk(name: string, browser: Browser, w: AwayHome, h: Hop, url: string): Promise<void> {
  const { context, page } = await open(browser, w, url)
  const prefix = name
  try {
    const three = await writeDemo(w, "three.png", 3 * PART_BYTES, 1)
    const two = await writeDemo(w, "two.png", 2 * PART_BYTES, 2)
    const five = await writeDemo(w, "five.png", 5 * PART_BYTES, 3)

    {
      await faults(page, { slowSendMs: 700 })
      const before = await stored(w)
      const started = Date.now()
      await attach(page, three.path)
      await status(page, "uploading").waitFor()
      await page.waitForFunction(
        () => /Uploading [1-9]\d?%/.test(document.querySelector("[data-attachment-status]")?.textContent ?? ""),
        null,
        { timeout: 10_000 },
      )
      const shown = await page.locator("[data-attachment-status]").innerText()
      check(`${prefix}: uploading shows progress`, /Uploading [1-9]\d?%/.test(shown), shown.replaceAll("\n", " · "))
      await page.evaluate(() => Reflect.get(window, "__attachSetHidden")(true))
      await page.waitForTimeout(500)
      await page.evaluate(() => Reflect.get(window, "__attachSetHidden")(false))
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      const elapsed = Date.now() - started
      check(`${prefix}: after background and back the upload finishes`, await confirmStored(w, before, sha(three.bytes), "slow/background"), `${elapsed} ms`)
      check(`${prefix}: the finished upload drops its cached bytes`, await waitNoPending(page))
      await clearAttachments(page)
    }

    {
      await faults(page, { slowSendMs: 800 })
      const before = await stored(w)
      await attach(page, two.path)
      await status(page, "uploading").waitFor()
      const marker = `${prefix} looks at this`
      const input = page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).last()
      await input.fill(marker)
      await input.press("Enter")
      await page.waitForTimeout(500)
      const chat = w.chats.get(TITLE)
      if (!chat) throw new Error("no seeded chat")
      const early = await readFile(chat.file, "utf8")
      check(`${prefix}: a message sent during upload waits for the file`, !early.includes(marker))
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      let said = ""
      for (let t = 0; t < 150; t++) {
        const now = await readFile(chat.file, "utf8")
        if (now.includes(marker)) {
          said = now.slice(early.length)
          break
        }
        await Bun.sleep(100)
      }
      check(`${prefix}: the message goes out once the file is stored`, said.includes(marker))
      check(`${prefix}: the message carries the stored image path`, /images\[0\]: \/\S+attach-/.test(said))
      await confirmStored(w, before, sha(two.bytes), "send waits")
      check(`${prefix}: the sent upload drops its cached bytes`, await waitNoPending(page))
    }

    {
      await faults(page, { slowSendMs: 900 })
      await attach(page, two.path)
      await status(page, "uploading").waitFor()
      let cached = false
      for (let t = 0; t < 100; t++) {
        if ((await idbPendingCount(page)) > 0) {
          cached = true
          break
        }
        await Bun.sleep(100)
      }
      check(`${prefix}: an upload keeps its bytes in IndexedDB while it waits`, cached)
      const remove = page.locator('[data-field="attachments"] button[aria-label="Remove two.png"]')
      await remove.click()
      check(`${prefix}: removing an upload deletes its cached bytes right away`, await waitNoPending(page))
    }

    {
      await faults(page, { slowSendMs: 600 })
      const before = await stored(w)
      const timer = setInterval(() => h.cut(), 2000)
      try {
        await attach(page, five.path)
        await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 30_000 })
      } finally {
        clearInterval(timer)
      }
      const stats = await faults(page, {}, false)
      check(`${prefix}: progress continues while the line drops every 2s`, await confirmStored(w, before, sha(five.bytes), "2s drops"))
      check(`${prefix}: a dropped part is retried instead of restarting`, (stats?.parts.length ?? 0) > 5, `${stats?.parts.length ?? 0} parts sent`)
      const parts = stats?.parts ?? []
      const maxAt = parts.reduce((best, p) => (p.offset > (parts[best]?.offset ?? -1) ? parts.indexOf(p) : best), 0)
      const restarted = maxAt > 0 && parts.slice(maxAt).some((p) => p.offset === 0)
      check(`${prefix}: resume never goes back to the first part`, !restarted)
      await clearAttachments(page)
    }

    {
      await faults(page, { slowSendMs: 1200 })
      const before = await stored(w)
      await attach(page, two.path)
      await status(page, "uploading").waitFor()
      await page.waitForFunction(
        () => /Uploading 50%/.test(document.querySelector("[data-attachment-status]")?.textContent ?? ""),
        null,
        { timeout: 20_000 },
      )
      h.offline(true)
      h.cut()
      await status(page, "waiting").waitFor()
      const waitingText = await page.locator("[data-attachment-status]").innerText()
      check(`${prefix}: an offline upload stays and says it waits`, /Waiting for network/.test(waitingText), waitingText.replaceAll("\n", " · "))
      const downAt = Date.now()
      await page.waitForTimeout(OUTAGE_MS)
      const still = await page.locator('[data-field="attachments"] li').count()
      check(`${prefix}: it is still there after ${Math.round(OUTAGE_MS / 1000)}s offline`, still === 1)
      h.offline(false)
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      const upAt = Date.now()
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      const resumed = await faults(page, {}, false)
      const parts = resumed?.parts ?? []
      const high = parts.findIndex((p) => p.offset > 0)
      check(
        `${prefix}: it resumes at the part after the one already stored`,
        high > 0 && parts.slice(high).every((p) => p.offset > 0),
        `${parts.map((p) => p.offset).join(",")}`,
      )
      check(`${prefix}: it finishes after the network returns`, await confirmStored(w, before, sha(two.bytes), "outage"), `down ${Date.now() - downAt} ms, resumed in ${Date.now() - upAt} ms`)
      await clearAttachments(page)
    }

    {
      await faults(page, { slowSendMs: 0, dropDoneReply: true })
      const before = await stored(w)
      await attach(page, two.path)
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      const stats = await faults(page, {}, false)
      const doneParts = stats?.parts.filter((p) => p.done) ?? []
      check(`${prefix}: a lost last answer is sent again with the same upload id`, (stats?.dropped ?? 0) === 1 && doneParts.length >= 2 && doneParts.every((p) => p.upload === doneParts[0]?.upload), `${stats?.dropped} dropped, ${doneParts.length} done parts`)
      check(`${prefix}: the file is stored once after the lost answer`, await confirmStored(w, before, sha(two.bytes), "lost last answer"))
      await clearAttachments(page)
    }

    {
      await faults(page, { corruptDone: "once" })
      const before = await stored(w)
      await attach(page, two.path)
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      const stats = await faults(page, {}, false)
      const doneParts = stats?.parts.filter((p) => p.done) ?? []
      check(`${prefix}: a checksum mismatch is retried once from the start`, (stats?.corrupted ?? 0) === 1 && doneParts.length >= 2 && doneParts[0]?.upload !== doneParts[1]?.upload)
      check(`${prefix}: the retried upload matches the picked bytes`, await confirmStored(w, before, sha(two.bytes), "corrupt once"))
      await clearAttachments(page)
    }

    {
      await faults(page, { corruptDone: "always" })
      const before = await stored(w)
      await attach(page, two.path)
      await status(page, "failed").waitFor({ timeout: 20_000 })
      const text = await page.locator("[data-attachment-status]").innerText()
      const thumbs = await page.locator('[data-field="attachments"] li').count()
      check(`${prefix}: a second checksum mismatch stops and keeps the file`, thumbs === 1 && /didn't match/.test(text), text.replaceAll("\n", " · "))
      const retry = page.locator("[data-attachment-status] button").filter({ hasText: "Retry" }).first()
      const remove = page.locator("[data-attachment-status] button").filter({ hasText: "Remove" }).first()
      check(`${prefix}: the failed file offers Retry and Remove`, (await retry.count()) === 1 && (await remove.count()) === 1)
      await faults(page, { corruptDone: "never" })
      await retry.click()
      await page.locator("[data-attachment-status]").waitFor({ state: "detached", timeout: 20_000 })
      check(`${prefix}: Retry finishes without picking the file again`, await confirmStored(w, before, sha(two.bytes), "failed retry"))
      check(`${prefix}: a retried upload drops its cached bytes`, await waitNoPending(page))
      await clearAttachments(page)
    }

    {
      await faults(page, { slowSendMs: 900 })
      const before = await stored(w)
      await attach(page, three.path)
      await status(page, "uploading").waitFor()
      for (let t = 0; t < 100; t++) {
        const saved = await page.evaluate(() => {
          const key = Object.keys(sessionStorage).find((k) => k.endsWith(".pending"))
          return key ? sessionStorage.getItem(key) : null
        })
        if (saved && saved.includes('"offset":1048576')) break
        await Bun.sleep(100)
      }
      await faults(page, {}, false)
      await page.reload()
      await page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).last().waitFor()
      await page.locator('[data-field="attachments"] li').filter({ visible: true }).first().waitFor({ timeout: 45_000 })
      const fresh = await waitFresh(w, before, 45_000)
      if (!fresh)
        console.log(
          "reload debug",
          prefix,
          await page.locator("[data-attachment-status]").innerText().catch(() => "(no status)"),
          await page.evaluate(() => ({
            pending: Object.entries(sessionStorage).filter(([k]) => k.endsWith(".pending")),
            dbs: typeof indexedDB,
          })),
          await faults(page, {}, false),
        )
      const resumed = await faults(page, {}, false)
      const reloadParts = resumed?.parts ?? []
      check(
        `${prefix}: after a reload the upload resumes at the next part`,
        reloadParts.length > 0 && reloadParts.every((p) => p.offset >= PART_BYTES),
        `parts ${reloadParts.map((p) => p.offset).join(",")}`,
      )
      check(`${prefix}: the resumed upload is whole`, await confirmStored(w, before, sha(three.bytes), "reload resume"))
      await clearAttachments(page)
    }

    {
      await faults(page, { slowSendMs: 1500 })
      await attach(page, two.path)
      await status(page, "uploading").waitFor()
      for (let t = 0; t < 100; t++) {
        const kept = await page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const open = indexedDB.open("rove-attachments")
              open.onerror = () => resolve(0)
              open.onsuccess = () => {
                const db = open.result
                if (!db.objectStoreNames.contains("pending-files")) {
                  db.close()
                  resolve(0)
                  return
                }
                const keys = db.transaction("pending-files", "readonly").objectStore("pending-files").getAllKeys()
                keys.onsuccess = () => {
                  db.close()
                  resolve(keys.result.filter((key) => !String(key).includes("#")).length)
                }
                keys.onerror = () => {
                  db.close()
                  resolve(0)
                }
              }
            }),
        )
        if (kept > 0) break
        await Bun.sleep(100)
      }
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const request = indexedDB.deleteDatabase("rove-attachments")
            request.onsuccess = request.onerror = () => resolve()
          }),
      )
      await page.reload()
      await page.locator('[data-tp-part="composer-input"]').filter({ visible: true }).last().waitFor()
      await status(page, "failed").waitFor({ timeout: 45_000 })
      const text = await page.locator("[data-attachment-status]").innerText()
      check(`${prefix}: a reload with no kept bytes says to pick the file again`, /needs to be picked again/.test(text), text.replaceAll("\n", " · "))
      check(`${prefix}: that file is still shown, not silently gone`, (await page.locator('[data-field="attachments"] li').count()) === 1)
      await clearAttachments(page)
    }

  } finally {
    await within(context.close(), 8000, "closing the page").catch(() => {})
  }
}

async function writeDemo(w: AwayHome, name: string, size: number, seed: number): Promise<{ path: string; bytes: Uint8Array }> {
  const bytes = demoBytes(size, seed)
  const path = join(w.home.root, name)
  await writeFile(path, bytes)
  return { path, bytes }
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
await sweepStale(tmpdir(), console.log)
claim(root)
let a: AwayHome | null = null
let bridge: Bridge | null = null
let h: Hop | null = null
let browser: Browser | null = null
try {
  const version = JSON.parse(await readFile(join(REPO, "packages/rove/package.json"), "utf8")).version as string
  a = await seedAway(root, join(REPO, "packages/rove"), version)
  bridge = await startBridge(a.home)
  h = await hop(Number(new URL(bridge.url).port))
  const url = pageUrl(bridge, h)
  for (let i = 0; i < 100; i++) {
    const ready = await fetch(url).then((r) => r.ok, () => false)
    if (ready) break
    await Bun.sleep(100)
  }
  for (const [name, kind] of matching(KINDS, process.env.ROVE_WALK_BROWSER, ([n], asked) => n === asked)) {
    browser = await within(kind.launch(), 30_000, `launching ${name}`)
    await walk(name, browser, a, h, url).catch((err: Error) => {
      check(`${name}: walk finished`, false, err.message.split("\n")[0])
    })
    await browser.close()
    browser = null
  }
} catch (err) {
  failures.push(err instanceof Error ? (err.stack ?? err.message) : String(err))
} finally {
  await browser?.close().catch(() => {})
  await h?.close().catch(() => {})
  if (bridge) await stopBridge(bridge).catch(() => {})
  if (a) stopHome(a.home)
  for (const problem of await release(root, false)) console.log(`cleanup: ${problem}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} failed:\n${failures.map((f) => `  ${f}`).join("\n")}`)
  process.exit(1)
}
console.log("attach: all steps passed")
process.exit(0)
