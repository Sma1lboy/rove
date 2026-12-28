import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { deflateSync } from "node:zlib"
import { chromium } from "playwright-core"
import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { reveal, row } from "./probe.ts"
import type { Report } from "./report.ts"
import { clear, newRoot } from "./roots.ts"

const BOX = `[...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)`
const MIDDLE = `(() => { const r = (${BOX})?.getBoundingClientRect(); return r ? [r.left + 60, r.top + r.height / 2] : null })()`
const ATTACH = `(() => { const r = document.querySelector('[data-tp-part="composer-attach"]')?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null })()`
const CHIPS = `[...document.querySelectorAll("button[aria-label^='Remove ']")].map((b) => b.getAttribute("aria-label").slice(7))`
const PICTURES = `[...document.querySelectorAll("li img[src^='data:image/']")].length`
const HINT = `[...document.querySelectorAll("*")].some((el) => el.childElementCount === 0 && el.textContent === "Drop to attach")`
const WATCH = `(() => {
  globalThis.__seen = []
  for (const type of ["change", "dragenter", "dragover", "dragleave", "drop", "paste"])
    document.addEventListener(type, (e) => {
      const data = e.dataTransfer ?? e.clipboardData
      const files = [...(data?.files ?? e.target.files ?? [])]
      __seen.push([type, data?.types.join(), files.map((f) => [f.name, f.size, f.type].join(" "))].join("|"))
    }, true)
})()`
const SHOWN = `[...document.querySelectorAll("img[data-gallery]")].map((i) => [i.alt.replace(/^.*attach-\\d{8}-[^-.]+-/, ""), i.complete, i.naturalWidth, i.naturalHeight, i.getBoundingClientRect().width > 0].join(" ")).sort()`
const SEEN = `__seen.splice(0).filter((line, i, all) => line !== all[i - 1])`

function png(width: number, height: number, noise = false) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2], 8)
  const pixels = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) pixels.set([x % 256, y % 256, 128], y * (width * 3 + 1) + 1 + x * 3)
  if (noise)
    for (let y = 0; y < height; y++)
      crypto.getRandomValues(pixels.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1)))
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex").slice(0, 16)

interface Side {
  ev(script: string): Promise<any>
  click(x: number, y: number): Promise<unknown>
  press(key: string): Promise<unknown>
  type(text: string): Promise<unknown>
  pick(at: [number, number], paths: string[]): Promise<unknown>
  drag(phase: number, at: [number, number], paths: string[]): Promise<unknown>
  paste(path: string): Promise<unknown>
  close(): Promise<void>
}

async function browserSide(url: string): Promise<Side> {
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url)
  const cdp = await page.context().newCDPSession(page)
  const types = ["dragEnter", "dragOver", "dragCancel", "drop"] as const
  return {
    ev: (script) => page.evaluate(script),
    click: (x, y) => page.mouse.click(x, y),
    press: (key) => page.keyboard.press(key),
    type: (text) => page.keyboard.type(text),
    pick: async ([x, y], paths) => {
      const chooser = page.waitForEvent("filechooser", { timeout: 8000 })
      await page.mouse.click(x, y)
      await (await chooser).setFiles(paths)
    },
    drag: (phase, [x, y], paths) =>
      cdp.send("Input.dispatchDragEvent", {
        type: types[phase]!,
        x,
        y,
        data: { items: [], files: paths, dragOperationsMask: 1 },
      }),
    paste: (path) =>
      page.evaluate(`(() => {
        const data = new DataTransfer()
        const bytes = Uint8Array.from(atob("${readFileSync(path).toString("base64")}"), (c) => c.charCodeAt(0))
        data.items.add(new File([bytes], "image.png", { type: "image/png" }))
        document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
      })()`),
    close: () => browser.close(),
  }
}

const tell = (app: App, what: object) => app.ev(`__host("attach-check", ${JSON.stringify(JSON.stringify(what))})`)

async function ourSide(url: string): Promise<Side & { app: App }> {
  const app = await launch({ ROVE_MYGO_URL: url })
  return {
    app,
    ev: app.ev,
    click: app.click,
    press: app.press,
    type: app.type,
    pick: async ([x, y], paths) => {
      await tell(app, { do: "dialog", paths })
      await app.click(x, y)
    },
    drag: (phase, [x, y], paths) => tell(app, { do: "drag", phase, x, y, paths }),
    paste: async (path) => {
      await tell(app, { do: "copy", pngFile: path })
      await sleep(200)
      await app.input({ type: "command", text: "paste" })
    },
    close: app.close,
  }
}

async function walk(side: Side, backend: Backend, files: string[], mark: string) {
  const [picture, note, other, photo, moving] = files as [string, string, string, string, string]
  const seen: Record<string, unknown> = {}
  const next = (await until("the plain chat's row", () => side.ev(row(PLAIN_CHAT)))) as [number, number]
  await side.click(...next)
  await sleep(1500)
  const box = (await until("the text box", () => side.ev(MIDDLE))) as [number, number]
  const button = (await until("the attach button", () => side.ev(ATTACH))) as [number, number]
  await side.ev(WATCH)
  const after = async (name: string, ms = 900) => {
    await sleep(ms)
    seen[name] = { events: await side.ev(SEEN), chips: await side.ev(CHIPS), hint: await side.ev(HINT) }
  }

  await side.pick(button, [picture, note, photo, moving])
  await after("picked four files", 2500)
  for (const phase of [0, 1]) await side.drag(phase, box, [other])
  await after("dragged over the box")
  for (const at of [150, 152]) await side.drag(1, [at, 300], [other])
  await after("dragged off the box")
  for (const phase of [0, 1, 3]) await side.drag(phase, box, [other])
  await after("dropped", 2000)
  await side.click(...box)
  await side.paste(picture)
  await after("picture pasted", 2000)
  seen.pictures = await side.ev(PICTURES)

  await side.click(...box)
  await side.type(mark)
  await side.press("Enter")
  const text = await until(
    "the message with its files",
    () => backend.sent(PLAIN_CHAT).find((t) => t.includes(mark)),
    15_000,
  ).catch(() => "")
  seen.sent = [...text.matchAll(/^(\w+)\[\d+\]: (\/.+)$/gm)].map(([, kind, path]) =>
    [kind, path!.replace(/^.*attach-\d{8}-[^-.]+-/, ""), sha(readFileSync(path!))].join(" "),
  )
  await sleep(3000)
  seen.shown = [...new Set((await side.ev(SHOWN)) as string[])]
  return seen
}

// Megabytes, as Activity Monitor counts them: pages freed but not yet taken back are not in it.
const footprint = (pid: number) => {
  const said = Bun.spawnSync(["vmmap", "--summary", String(pid)]).stdout.toString()
  const [, n, unit] = /Physical footprint: +([\d.]+)([MG])/.exec(said)!
  return Number(n) * (unit === "G" ? 1024 : 1)
}

async function pasteAndRemove(app: App, path: string, times: number) {
  const box = (await app.ev(MIDDLE)) as [number, number]
  await app.click(...box)
  for (let i = 0; i < times; i++) {
    await tell(app, { do: "copy", pngFile: path })
    await sleep(200)
    await app.input({ type: "command", text: "paste" })
    await until("the pasted picture's chip", () => app.ev(`${CHIPS}.length === 1`), 8000)
    await sleep(500)
    await app.click(
      ...((await app.ev(
        `(() => { const r = document.querySelector("button[aria-label^='Remove ']").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()`,
      )) as [number, number]),
    )
    await until("the chip gone", () => app.ev(`${CHIPS}.length === 0`), 8000)
  }
  await tell(app, { do: "copy", text: "x" })
  await sleep(6000)
  return footprint(app.pid)
}

const SESSION = "Upgrade React to 19"
const TERM_MIDDLE: [number, number] = [900, 400]
const SCREEN = "globalThis.__terminal?.snapshot() ?? ''"
const plain = (text: string) => text.replace(/\x1b\[[\d;?<>=]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")

async function walkTerminal(report: Report, url: string, note: string) {
  const app = await launch({ ROVE_MYGO_URL: url })
  try {
    await until(SESSION, () => app.ev(reveal(SESSION)))
    await sleep(300)
    await app.click(...((await until(SESSION, () => app.ev(row(SESSION)))) as [number, number]))
    await until("the terminal", () => app.ev("!!globalThis.__terminal?.sized"))
    await sleep(500)
    await app.click(...TERM_MIDDLE)
    const typed = async (what: string) => {
      return until(
        what,
        async () => {
          const screen = plain(await app.ev(SCREEN)).replace(/\r?\n/g, "")
          const found = [...screen.matchAll(/(\/\S+?attach-\d{8}-[^-.\s]+-note\.txt)/g)]
          return found.length ? found : undefined
        },
        8000,
      )
    }
    const clearLine = async () => {
      await app.press("Ctrl+C")
      await app.input({ type: "text", text: "clear" })
      await app.press("Enter")
      await sleep(400)
    }
    await clearLine()
    for (const phase of [0, 1, 3]) await tell(app, { do: "drag", phase, x: 900, y: 400, paths: [note] })
    const dropped = await typed("the dropped file's path").catch(() => [])
    const path = dropped.at(-1)?.[1]
    report.add(
      "attachments: a file dropped on the terminal is uploaded and its path typed",
      !!path && existsSync(path) && sha(readFileSync(path)) === sha(readFileSync(note)),
      path ?? "no path",
    )
    await clearLine()
    await tell(app, { do: "copy", paths: [note] })
    await sleep(200)
    await app.input({ type: "command", text: "paste" })
    const pasted = await typed("the pasted file's path").catch(() => [])
    report.add(
      "attachments: a file pasted into the terminal is uploaded and its path typed",
      !!pasted.at(-1)?.[1] && pasted.at(-1)![1] !== path,
      pasted.at(-1)?.[1] ?? "no path",
    )
  } finally {
    await app.close()
  }
}

function pixel(png: string, x: number, y: number) {
  const bmp = `${png}.bmp`
  Bun.spawnSync(["sips", "-s", "format", "bmp", png, "--out", bmp])
  const b = readFileSync(bmp)
  const [start, width, height, bytes] = [b.readUInt32LE(10), b.readInt32LE(18), b.readInt32LE(22), b.readUInt16LE(28) / 8]
  const row = height > 0 ? height - 1 - y : y
  const at = start + row * (Math.ceil((width * bytes) / 4) * 4) + x * bytes
  return { rgb: [b[at + 2]!, b[at + 1]!, b[at]!], width }
}

async function walkRevoke(report: Report, app: App, root: string) {
  const held = async () => {
    const before = app.log().split("blob pictures held: ").length
    await tell(app, { do: "pictures" })
    const parts = await until("the count of pictures", () => {
      const all = app.log().split("blob pictures held: ")
      return all.length > before ? all : undefined
    })
    return Number.parseInt(parts.at(-1)!)
  }
  await app.ev(`(() => {
    const url = URL.createObjectURL(new Blob([Uint8Array.fromBase64("${png(100, 100).toString("base64")}")], { type: "image/png" }))
    const list = document.createElement("div")
    list.style.cssText = "position:fixed;left:0;top:0;width:200px;height:200px;overflow:auto;z-index:99999;background:#000"
    const img = document.createElement("img")
    img.style.cssText = "display:block;width:100px;height:100px"
    img.src = url
    const rest = document.createElement("div")
    rest.style.height = "2000px"
    list.append(img, rest)
    document.body.append(list)
    globalThis.__revoked = { url, list, img }
  })()`)
  await sleep(500)
  const before = await held()
  await app.ev("URL.revokeObjectURL(__revoked.url)")
  await app.ev("__revoked.list.scrollTop = 1500")
  await sleep(300)
  await app.ev("__revoked.list.scrollTop = 0")
  // A new node for the same element, which has to find the picture again.
  await app.ev(`__revoked.img.style.pointerEvents = "none"`)
  await sleep(500)
  const shot = `${root}/revoked.png`
  await app.shot(shot)
  const scale = pixel(shot, 0, 0).width / ((await app.ev("innerWidth")) as number)
  const { rgb } = pixel(shot, Math.round(50 * scale), Math.round(50 * scale))
  report.add(
    "attachments: a revoked picture stays on screen after scrolling and redrawing",
    [50, 50, 128].every((v, i) => Math.abs(rgb[i]! - v) < 16) && (await held()) === before,
    `pixel ${rgb.join()}`,
  )
  await app.ev("__revoked.list.remove()")
  await sleep(300)
  const after = await held()
  report.add("attachments: a revoked picture is freed when no element shows it", after === before - 1, `${before} → ${after}`)
}

export async function checkAttachments(report: Report, backend: Backend) {
  const root = newRoot("files")
  mkdirSync(`${root}/files`)
  const file = (name: string, content: Buffer | string) => {
    const path = `${root}/files/${name}`
    writeFileSync(path, content)
    return path
  }
  const picture = file("shot.png", png(600, 400))
  const note = file("note.txt", "hello attachments\n")
  const other = file("notes.md", "# dropped\n")
  const sips = (from: string, format: string, name: string) => {
    const path = `${root}/files/${name}`
    Bun.spawnSync(["sips", "-s", "format", format, from, "--out", path])
    return path
  }
  const photo = sips(picture, "jpeg", "photo.jpg")
  const moving = sips(picture, "gif", "moving.gif")
  const large = file("large.png", png(3000, 2000, true))
  const results: Record<string, unknown>[] = []
  try {
    for (const [i, start] of [browserSide, ourSide].entries()) {
      const side = await start(backend.url)
      try {
        const mark = `attach${i}z`
        const sending = walk(side, backend, [picture, note, other, photo, moving], mark)
        results.push(await sending)
        if ("app" in side) {
          const app = (side as { app: App }).app
          const box = (await app.ev(MIDDLE)) as [number, number]
          for (const phase of [0, 1]) await side.drag(phase, box, [note])
          await sleep(300)
          await side.drag(2, box, [note])
          await sleep(300)
          report.add("attachments: the hint goes when a drag leaves the window", (await app.ev(HINT)) === false)
          await side.press("Escape")
          await walkRevoke(report, app, root)
          const once = await pasteAndRemove(app, large, 2)
          const many = await pasteAndRemove(app, large, 6)
          const size = readFileSync(large).length / 1048576
          report.add(
            "attachments: a removed pasted picture is not kept in memory",
            many - once < 3 * size,
            `${size.toFixed(1)} MB picture; after 2 pastes ${once.toFixed(0)} MB, after 6 more ${many.toFixed(0)} MB`,
          )
          const refused = await side.ev(
            `new File(["x"], "x").size === 1 && new Promise((ok) => { __host("file-read", "990 4242 0 10"); setTimeout(() => ok(true), 300) })`,
          )
          const log = app.log()
          report.add(
            "attachments: the page cannot read a file it was not handed",
            refused === true && log.includes("file not read: no such file or range"),
          )
        }
      } finally {
        await side.close()
      }
    }
    const [theirs, ours] = results
    for (const [name, value] of Object.entries(theirs!)) {
      const mine = JSON.stringify(ours![name])
      report.add(
        `attachments: ${name}`,
        mine === JSON.stringify(value),
        mine === JSON.stringify(value) ? mine.slice(0, 160) : `Chromium ${JSON.stringify(value)} ≠ ${mine}`,
      )
    }
    await walkTerminal(report, backend.url, note)
  } finally {
    clear(root)
  }
}
