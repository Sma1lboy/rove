import { appendFile, readFile, readdir, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserContextOptions, Page } from "@playwright/test"
import { EDITOR, type Edge, PHONE, WIDE, bytes, openEditor, until } from "./edge-page.ts"
import type { Scene } from "./edges.ts"

const SHOTS = process.env.ROVE_FILES_SHOTS
const MB = 1024 * 1024
const LINE = "const value = { id: 12345, name: 'some name', items: [1, 2, 3] } // a line of text\n"
const textOf = (mb: number) => LINE.repeat(Math.floor((mb * MB - 100) / LINE.length))
const LOOKS: readonly (readonly [string, BrowserContextOptions])[] = [
  ["1440", WIDE],
  ["390", PHONE],
]
const ms = (since: number) => Math.round(performance.now() - since)
const cleared = (dir: string) => until(async () => !(await readdir(dir)).some((name) => name.startsWith(".rove-")), 3_000)

async function heapOf(page: Page): Promise<string> {
  const cdp = await page.context().newCDPSession(page).catch(() => null)
  if (!cdp) return "not measured"
  await cdp.send("HeapProfiler.collectGarbage")
  const { usedSize } = await cdp.send("Runtime.getHeapUsage")
  return `${Math.round(usedSize / MB)} MB`
}

async function keystroke(page: Page): Promise<number> {
  const times: number[] = []
  for (let i = 0; i < 9; i++) {
    const start = performance.now()
    await page.keyboard.type("x")
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
    times.push(ms(start))
  }
  return times.sort((a, b) => a - b)[4] as number
}

const sized = (mb: number, [width, look]: (typeof LOOKS)[number]): Scene => [
  `${mb} MB at ${width}`,
  async ({ browser, at, check, dir }, file) => {
    const before = textOf(mb)
    const path = await file(`long-${mb}-${width}.ts`, before)
    const { page, type, opened } = await openEditor(await browser.newContext(look), at, path)
    await type("!")
    const key = await keystroke(page)
    const typed = performance.now()
    const want = before.length + 10
    const saved = await until(async () => (await stat(path)).size === want, 60_000)
    const save = ms(typed)
    check(`${mb} MB at ${width}: what is typed is saved and every other byte stays`, saved && (await bytes(path)) === `${before}!xxxxxxxxx`)
    check(`${mb} MB at ${width}: nothing is left beside it`, await cleared(dir))
    console.log(`  ${mb} MB at ${width}: opened after ${opened} ms, key ${key} ms, saved after ${save} ms, page heap ${await heapOf(page)}`)
  },
]

async function wholeAfter(edge: Edge, path: string, before: string, stop: (after: number) => Promise<void>): Promise<void> {
  const sizes = new Set<number>()
  let watching = true
  const watch = (async () => {
    while (watching) {
      sizes.add((await stat(path).catch(() => ({ size: -1 }))).size)
      await Bun.sleep(5)
    }
  })()
  await stop(3000)
  await Bun.sleep(1500)
  watching = false
  await watch
  const now = (await bytes(path)) ?? ""
  edge.check("the file is the old one or the new one, never a part", now.startsWith(before) && /^!*$/.test(now.slice(before.length)), now.length - before.length)
  edge.check("and no reader ever saw it missing or short", [...sizes].every((size) => size >= before.length), [...sizes])
  edge.check("and nothing is left beside it", await cleared(edge.dir))
}

export async function pickEncoding(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: /^Text encoding/ }).filter({ visible: true }).first().click()
  await page.getByText(name, { exact: true }).filter({ visible: true }).last().click()
}

const encoded = ([width, look]: (typeof LOOKS)[number]): Scene => [
  `other encodings at ${width}`,
  async ({ browser, at, check }, file) => {
    const path = await file(`gbk-${width}.txt`, "soon GBK")
    const { page, type, shows, reload } = await openEditor(await browser.newContext(look), at, path)
    const gbk = Buffer.from("b3c7cad00d0a78", "hex")
    await writeFile(path, gbk)
    const ask = page.locator("[data-pick-encoding]").filter({ visible: true })
    check(`a GBK file asks for its encoding at ${width}`, await until(() => ask.isVisible()))
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `encoding-ask-${width}.png`) })
    await pickEncoding(page, "GBK / GB18030")
    check(`and shows its text once picked at ${width}`, await shows("城市"))
    await type("中")
    const want = Buffer.concat([gbk, Buffer.from("d6d0", "hex")]).toString("latin1")
    check(`and is saved in it at ${width}`, await until(async () => (await bytes(path)) === want), await bytes(path))
    await reload()
    check(`and opens in it after a reload at ${width}`, await shows("城市"))
    const saved = page.locator("output").filter({ visible: true, hasText: /^Saved$/ })
    await (await saved.elementHandle())?.waitForElementState("stable")
    check(`and the word Saved is whole beside the encoding at ${width}`, await saved.evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `encoding-open-${width}.png`) })

    await writeFile(path, Buffer.from("caf\xe9 \xff", "latin1"))
    check(`a file that is not exactly GBK asks again at ${width}`, await until(() => ask.isVisible()))
    await pickEncoding(page, "Windows-1252")
    check(`Windows-1252 shows it at ${width}`, await shows("café"))
    await type("城")
    const said = page.locator("output[data-tone=error]").filter({ visible: true, hasText: "Not saved: Windows-1252 has no 城" })
    check(`a character the encoding lacks is named at ${width}`, await until(() => said.isVisible()))
    check(`and not cut off at ${width}`, await said.evaluate((el) => el.scrollWidth <= el.clientWidth))
    check(`and nothing was written at ${width}`, (await bytes(path)) === "caf\xe9 \xff", await bytes(path))
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `encoding-lacks-${width}.png`) })
    await page.keyboard.press("Backspace")
    await page.keyboard.type("!")
    check(`and without it the text is saved at ${width}`, await until(async () => (await bytes(path)) === "caf\xe9 \xff!"), await bytes(path))
  },
]

const LATER_MS = 45_000
export const OPENS: readonly Scene[] = LOOKS.flatMap(([width, look]) =>
  [10, 25, 50].map((mb): Scene => {
    const name = `open ${mb} MB at ${width}`
    return [
      name,
      async ({ browser, at, check }, file) => {
        const path = await file(`open-${mb}-${width}.ts`, textOf(mb))
        const context = await browser.newContext(look)
        try {
          const { opened } = await openEditor(context, at, path)
          check(`${name}: opened after ${opened} ms`, true)
        } catch (err) {
          const since = performance.now()
          const page = context.pages()[0]
          if (SHOTS) await page?.screenshot({ path: join(SHOTS, `${name.replace(/\W+/g, "-")}-at-15s.png`) }).catch((why) => console.log(`  no picture of ${name}: ${String(why).split("\n")[0]}`))
          const came = await page?.locator(EDITOR).filter({ visible: true }).waitFor({ timeout: LATER_MS }).then(() => true, () => false)
          console.log(`  ${name}: ${came ? `the editor came ${ms(since)} ms later` : "still no editor 45 s later"}`)
          throw err
        }
      },
    ]
  }),
)

export const LARGE: readonly Scene[] = [
  ...LOOKS.flatMap((look) => [1, 10, 25, 50].map((mb) => sized(mb, look))),
  ...LOOKS.map(encoded),
  ["characters of two units where the parts meet", async ({ browser, at, check }, file) => {
    const before = `${"😀".repeat(40)}\n`.repeat(56_000)
    const cutInside = [1, 4].every((mb) => /[\uD800-\uDBFF]/.test(before[mb * MB - 1] as string))
    const path = await file("pairs.txt", before)
    const { type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("!")
    const want = Buffer.from(`${before}!`)
    check("two-unit characters cut by the parts are saved whole", cutInside && (await until(async () => (await readFile(path)).equals(want), 30_000)))
  }],
  ["encodings: the mark of a UTF-16 file outlives its text", async ({ browser, at, check }, file) => {
    const path = await file("marked.txt", "")
    await writeFile(path, Buffer.from("\uFEFFold 城市", "utf16le"))
    const { page, type } = await openEditor(await browser.newContext(WIDE), at, path)
    await type("")
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.type("new")
    const want = Buffer.from("\uFEFFnew", "utf16le")
    check("all of a UTF-16 file typed over keeps its mark", await until(async () => (await readFile(path)).equals(want)), await bytes(path))
  }],
  ["a 25 MB log opens while it grows", async ({ browser, at, check }, file) => {
    const path = await file("growing.log", textOf(25))
    const timer = setInterval(() => void appendFile(path, LINE), 100)
    try {
      const { page } = await openEditor(await browser.newContext(WIDE), at, path)
      check("a log that keeps growing opens", await page.locator(".cm-line").first().isVisible())
    } finally {
      clearInterval(timer)
    }
  }],
  ["the line drops while 25 MB is saved", async (edge, file) => {
    const before = textOf(25)
    const path = await file("cut.txt", before)
    const { type, cut } = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    for (const more of [50, 200, 500])
      await wholeAfter(edge, path, before, async (after) => {
        await type("!")
        await Bun.sleep(after + more)
        await cut(true)
        await Bun.sleep(300)
        await cut(false)
      })
    edge.check("and it is saved once the line is back", await until(async () => (await bytes(path)) === `${before}!!!`, 60_000))
  }],
  ["the page closes while 25 MB is saved", async (edge, file) => {
    for (const more of [50, 300]) {
      const before = textOf(25)
      const path = await file(`shut-${more}.txt`, before)
      const { page, type } = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
      await wholeAfter(edge, path, before, async (after) => {
        await type("!")
        await Bun.sleep(after + more)
        await page.close()
      })
    }
  }],
  ["two windows save 25 MB at once", async (edge, file) => {
    const before = textOf(25)
    const path = await file("both.txt", before)
    const one = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    const two = await openEditor(await edge.browser.newContext(WIDE), edge.at, path)
    await Promise.all([one.type("1"), two.type("2")])
    const either = await until(async () => /^[12]$/.test(((await bytes(path)) ?? "").slice(before.length)), 60_000)
    edge.check("of two windows one is saved whole", either && ((await bytes(path)) ?? "").startsWith(before))
    const told = await until(async () => (await one.conflict(100)) !== (await two.conflict(100)), 30_000)
    edge.check("and the other one is told", told)
  }],
]
