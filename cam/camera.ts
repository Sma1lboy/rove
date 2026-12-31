// The camera: drives a page like a person and records what the browser draws.
// The page is laid out at `layout` CSS px; the lens films one 16:9 part of it straight at 3840×2160, so nothing is ever enlarged.
// The pointer is not in the picture: its path, clicks and shape go to marks.json and the film draws it.
// Take folder: <out>/<take>/marks.json, <out>/<take>/<shot>/frames.json, NNNNNN.png, plate-<name>.png (see duet/brief-camera.md).
import { mkdirSync } from "node:fs"
import { join } from "node:path"

type Rect = [x: number, y: number, w: number, h: number]
type Locator = { isVisible(): Promise<boolean>; boundingBox(o?: { timeout: number }): Promise<{ x: number; y: number; width: number; height: number } | null>; textContent(): Promise<string | null>; first(): Locator }
type Target = Locator | string | { x: number; y: number }
type State = (() => Promise<boolean>) | { text: string } | { gone: string } | { visible: Locator }
type Shot = {
  ok: boolean; error?: string; duration: number; began: number; rates: number[][]
  events: Record<string, number>; views: number[][]; marks: Record<string, { t: number; x: number; y: number; w: number; h: number; text: string }[]>
  pointer: number[][]; cursor: [number, string][]; clicks: { down: number; up: number; x: number; y: number; mark?: string }[]
  keys: [number, string][]; plates: Record<string, { file: string; t: number; scale: number; rect: Rect; tiles?: { file: string; rect: Rect }[] }>
}

// DSF 2 films 3840×2160, DSF 3 films 5760×3240 (about a fifth fewer frames a second): for shots where the camera roams over the whole page
// On a browser of its own the camera asks for a 1920×1080 window at DSF 2. On somebody else's page (cdp) it takes the window as it is:
// there SURFACE is the size of the frames wanted and DSF the scale the window really has (SURFACE=3840,2160 DSF=1 on a plain display).
const SURFACE = (process.env.SURFACE ?? "1920,1080").split(",").map(Number), DSF = Number(process.env.DSF ?? 2)
const round = (n: number) => Math.round(n * 1000) / 1000
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

export async function openCamera(o: { url?: string; cdp?: string; out: string; take: string; lang?: "zh" | "en"; layout?: [number, number]; seed?: number; pace?: number }) {
  const { chromium } = await import(process.env.PLAYWRIGHT ?? "@playwright/test")
  const layout = o.layout ?? [1280, 720]
  let pace = o.pace ?? 1
  let seed = o.seed ?? 1
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const between = (a: number, b: number) => a + (b - a) * random()

  // Playwright's headless browser draws with software unless told otherwise: about 13 frames a second of a real page at this size, against 100 with the graphics chip
  const browser = o.cdp ? await chromium.connectOverCDP(o.cdp) : await chromium.launch({ args: [`--force-device-scale-factor=${DSF}`, `--window-size=${SURFACE.join(",")}`, "--use-angle=metal", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"] })
  const context = o.cdp ? browser.contexts()[0] : await browser.newContext({ viewport: null, colorScheme: "dark", locale: o.lang === "en" ? "en-US" : "zh-CN" })
  // an app's own page: the one served from this computer
  const page = o.cdp ? context.pages().find((one: { url(): string }) => /127\.0\.0\.1|localhost/.test(one.url())) : await context.newPage()
  if (!page) throw new Error("the app shows no page to film")
  const cdp = await context.newCDPSession(page)

  let lensNow: Rect = [0, 0, layout[0], layout[1]]
  const setLens = async ([x, y, w]: number[]) => {
    lensNow = [round(x as number), round(y as number), round(w as number), round(((w as number) * 9) / 16)]
    // the corner is in device px, the size in CSS px: measured, not documented
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: layout[0], height: layout[1], deviceScaleFactor: o.cdp ? DSF : 0, mobile: false, viewport: { x: lensNow[0] * DSF, y: lensNow[1] * DSF, width: lensNow[2], height: lensNow[3], scale: SURFACE[0]! / lensNow[2] } })
  }
  await setLens(lensNow)

  const dir = join(o.out, o.take)
  mkdirSync(dir, { recursive: true })
  const marksFile = Bun.file(join(dir, "marks.json"))
  const all = (await marksFile.exists()) ? await marksFile.json() : { version: 1, take: o.take, lang: o.lang ?? "zh", scale: (SURFACE[0]! * DSF) / layout[0], viewport: layout, shots: {} }

  // one clock: seconds since the epoch. Frames carry Chrome's time of drawing, everything else is stamped here on the same computer.
  let shot: Shot | null = null, shotDir = "", t0 = 0, frames: [number, string][] = [], writes: Promise<unknown>[] = [], blind = 0
  let lastFrame: { data: string; at: number } | null = null
  // a long wait keeps four frames a second; the four seconds before the awaited state are kept in full, from memory
  let thinFrom = Infinity, lastKept = 0, waiting = false
  const held: { data: string; t: number }[] = []
  // something happened: what memory holds is kept, and the next four seconds are filmed in full
  const full = () => { for (const one of held.splice(0)) keep(one.data, one.t); thinFrom = waiting ? Date.now() / 1000 - t0 + 4 : Infinity }
  const now = () => round(Date.now() / 1000 - t0)
  const keep = (data: string, t: number) => {
    const name = `${String(frames.length + 1).padStart(6, "0")}.png`
    frames.push([round(t), name])
    writes.push(Bun.write(join(shotDir, name), Buffer.from(data, "base64")))
  }
  cdp.on("Page.screencastFrame", (e: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
    cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {})
    lastFrame = { data: e.data, at: e.metadata.timestamp }
    if (!shot || e.metadata.timestamp <= blind) return
    const t = Math.max(0, e.metadata.timestamp - t0)
    if (t > thinFrom && t - lastKept < 0.25) {
      held.push({ data: e.data, t })
      while (held[0]!.t < t - 4) held.shift()
      return
    }
    lastKept = t
    keep(e.data, t)
  })
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: 8000, maxHeight: 8000 })

  const pointer = { x: layout[0] * 0.6, y: layout[1] * 0.55 }
  const named: Record<string, Locator> = {}
  const boxOf = async (target: Locator) => {
    const box = await target.first().boundingBox()
    if (!box) throw new Error("the target is not on the page")
    return box
  }
  const shape = async () => {
    const css = (await page.evaluate(([x, y]: number[]) => { const el = document.elementFromPoint(x as number, y as number); return el ? getComputedStyle(el).cursor : "default" }, [pointer.x, pointer.y])) as string
    const kind = css === "pointer" ? "pointer" : css === "text" ? "text" : "default"
    if (shot && shot.cursor.at(-1)?.[1] !== kind) shot.cursor.push([now(), kind])
  }
  // over another program's window the page must not feel the pointer: there it only goes into the marks
  const put = async (x: number, y: number, ghost = false) => {
    pointer.x = x; pointer.y = y
    if (!ghost) await page.mouse.move(x, y)
    shot?.pointer.push([now(), round(x), round(y)])
  }
  const remark = async () => {
    if (!shot) return
    for (const [name, target] of Object.entries(named)) {
      // a mark that is not on the page now is skipped at once: asking for its box would wait half a minute
      const box = (await target.first().isVisible().catch(() => false)) ? await target.first().boundingBox({ timeout: 500 }).catch(() => null) : null
      if (!box) continue
      const one = { t: now(), x: round(box.x), y: round(box.y), w: round(box.width), h: round(box.height), text: ((await target.first().textContent().catch(() => "")) ?? "").trim().slice(0, 80) }
      const had = (shot.marks[name] ??= []).at(-1)
      if (!had || had.x !== one.x || had.y !== one.y || had.w !== one.w || had.h !== one.h || had.text !== one.text) shot.marks[name]!.push(one)
    }
  }

  const cam = {
    page, cdp, layout,
    /** One clip. Frames outside a shot are thrown away. `lens` is the part of the page it is filmed from: [x, y, w]. */
    async shot(id: string, lens: number[] | null, run: () => Promise<void>) {
      if (lens) { await setLens(lens); await sleep(150) }
      shotDir = join(dir, id)
      mkdirSync(shotDir, { recursive: true })
      frames = []; writes = []; lastKept = 0
      for (const name of Object.keys(named)) delete named[name]
      const s: Shot = { ok: true, duration: 0, began: 0, rates: [], events: { start: 0 }, views: [], marks: {}, pointer: [], cursor: [], clicks: [], keys: [], plates: {} }
      t0 = Date.now() / 1000
      s.began = t0
      if (lastFrame) keep(lastFrame.data, 0)
      s.views.push([0, ...lensNow]); s.pointer.push([0, round(pointer.x), round(pointer.y)])
      shot = s
      await shape()
      try { await run() } catch (error) { s.ok = false; s.error = String(error); console.error(`shot ${id}:`, error) }
      await remark()
      s.duration = now(); s.events.end = s.duration
      shot = null
      await Promise.all(writes)
      frames.sort((a, b) => a[0] - b[0]) // frames kept from memory after a wait were numbered late
      await Bun.write(join(shotDir, "frames.json"), JSON.stringify(frames))
      all.shots[id] = s
      await Bun.write(join(dir, "marks.json"), JSON.stringify(all))
      const gaps = frames.slice(1).map((f, i) => f[0] - frames[i]![0]).sort((a, b) => a - b)
      console.log(`shot ${id}: ${s.ok ? "ok" : "FAILED"}, ${s.duration.toFixed(1)} s, ${frames.length} frames, events ${Object.entries(s.events).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ")}${gaps.length ? `, longest gap ${gaps.at(-1)!.toFixed(2)} s` : ""}`)
      return s
    },
    /** Films another part of the page from now on. The frames of the change itself are dropped. */
    async lens(to: number[]) {
      blind = Infinity
      await setLens(to)
      await sleep(120)
      const t = now()
      shot?.views.push([t, ...lensNow])
      if (shot && lastFrame) keep(lastFrame.data, t) // the browser drew one frame through the new lens when it changed
      blind = Date.now() / 1000
    },
    event(name: string) { if (shot) shot.events[name] = now(); return remark() },
    /** Waits for a state of the page, never for a time. The event gets the moment the state was first seen. */
    async until(name: string, state: State, { timeout = 180 } = {}) {
      const test = typeof state === "function" ? state
        : "text" in state ? () => page.getByText(state.text).first().isVisible()
        : "gone" in state ? async () => !(await page.getByText(state.gone).first().isVisible())
        : () => (state.visible as unknown as { isVisible(): Promise<boolean> }).isVisible()
      const began = Date.now()
      waiting = true; thinFrom = now() + 4
      try {
        while (!(await test().catch(() => false))) {
          if (Date.now() - began > timeout * 1000) throw new Error(`"${name}" did not come within ${timeout} s`)
          await sleep(40)
        }
      } finally {
        waiting = false
        full()
      }
      await cam.event(name)
    },
    /** Notes the moment a state is first seen, while the shot goes on with other things: a notice that comes when it likes. `then` runs once at that moment. */
    watch(name: string, state: () => Promise<boolean>, then?: () => Promise<unknown>) {
      const mine = shot
      void (async () => { while (shot === mine && mine && !(name in mine.events)) { if (await state().catch(() => false)) { mine.events[name] = now(); full(); await then?.().catch((error) => console.error(`after ${name}:`, error)); break } await sleep(50) } })()
    },
    mark(name: string, target: Locator) { named[name] = target; return remark() },
    async place(target: Target) {
      if (typeof target === "object" && "x" in target) return target
      const box = await boxOf(typeof target === "string" ? named[target]! : target)
      // a hand does not hit the middle
      return { x: box.x + box.width * between(0.38, 0.62), y: box.y + box.height * between(0.4, 0.62) }
    },
    /** The pointer travels like a hand: off fast, slowing into the target, on a slightly bent path. */
    async move(target: Target, { time, ghost }: { time?: number; ghost?: boolean } = {}) {
      const to = await cam.place(target), from = { ...pointer }
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      if (dist < 2) return
      const length = (time ?? clamp(0.25 + 0.16 * Math.log2(dist / 60 + 1), 0.3, 0.95)) * pace * between(0.92, 1.08)
      const bow = dist * between(0.03, 0.07) * (random() < 0.5 ? -1 : 1), nx = -(to.y - from.y) / dist, ny = (to.x - from.x) / dist
      const began = performance.now()
      let n = 0
      for (;;) {
        const u = clamp((performance.now() - began) / 1000 / length, 0, 1), v = u ** 0.7
        const s = 10 * v ** 3 - 15 * v ** 4 + 6 * v ** 5, side = Math.sin(Math.PI * s) * bow
        await put(from.x + (to.x - from.x) * s + nx * side, from.y + (to.y - from.y) * s + ny * side, ghost)
        if (++n % 12 === 0 && !ghost) await shape()
        if (u >= 1) break
        await sleep(6)
      }
      if (ghost) { if (shot && shot.cursor.at(-1)?.[1] !== "default") shot.cursor.push([now(), "default"]) } else await shape()
    },
    /** `act` presses something the page cannot reach (another program's button) in place of the mouse. */
    async click(target: Target, { mark, act }: { mark?: string; act?: () => unknown } = {}) {
      await cam.move(target, { ghost: !!act })
      await sleep(between(110, 200) * pace)
      const down = now()
      if (act) await act()
      else { await page.mouse.down(); await sleep(between(70, 105) * pace); await page.mouse.up() }
      shot?.clicks.push({ down, up: now(), x: round(pointer.x), y: round(pointer.y), ...(mark ? { mark } : {}) })
      await sleep(30)
      if (!act) await shape()
    },
    /** Types into the field that has the focus, word by word: Chinese words arrive whole, as from an input method; Latin letters and digits one by one.
     *  The rhythm is a person's (refs/REFERENCE.md §5: gaps of 80 to 540 ms, uneven): a word takes the time to spell and pick it, digits are slower than letters, a comma is a breath. */
    async type(words: string[]) {
      for (const word of words) {
        if (/^[\x20-\x7e–]+$/.test(word)) {
          for (const letter of word) {
            await sleep(between(75, 125) * (/[0-9:–]/.test(letter) ? 1.3 : 1) * pace)
            await cdp.send("Input.insertText", { text: letter })
            shot?.keys.push([now(), letter === " " ? "space" : "key"])
          }
        } else {
          await sleep((between(110, 170) + [...word].length * between(70, 95) + (/^[，。：；？！]/.test(word) ? between(120, 240) : 0)) * pace)
          await cdp.send("Input.insertText", { text: word })
          shot?.keys.push([now(), "commit"])
        }
      }
    },
    async press(key: string) {
      await page.keyboard.press(key)
      shot?.keys.push([now(), key === "Enter" ? "enter" : key === "Backspace" ? "backspace" : "key"])
    },
    /** A still of the page as it is now, at `scale` times the layout (6 = 7680×4320 for the whole page). Taken through the whole-page lens; the lens of the shot comes back after it. */
    async plate(name: string, { rect = [0, 0, layout[0], layout[1]] as Rect, scale = 6 } = {}) {
      if (!shot) throw new Error("a plate belongs to a shot")
      const t = now(), back = lensNow, away = back[2] !== layout[0]
      if (away) { blind = Infinity; await setLens([0, 0, layout[0]]); await sleep(120) }
      // An app's window cannot draw a still larger than the surface it films on in one piece (parts of it stay undrawn): there it is taken in parts,
      // each taken again until two in a row weigh the same, and put together afterwards (import.ts)
      const cols = o.cdp ? Math.ceil((rect[2] * scale) / SURFACE[0]!) : 1, lines = o.cdp ? Math.ceil((rect[3] * scale) / SURFACE[1]!) : 1
      const tiles: { file: string; rect: Rect }[] = []
      for (let line = 0; line < lines; line++) for (let col = 0; col < cols; col++) {
        const part: Rect = [rect[0] + (col * rect[2]) / cols, rect[1] + (line * rect[3]) / lines, rect[2] / cols, rect[3] / lines]
        const still = async () => ((await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: part[0], y: part[1], width: part[2], height: part[3], scale: scale / DSF }, captureBeyondViewport: false })) as { data: string }).data
        let data = await still()
        for (let i = 0; o.cdp && i < 5; i++) { const had = data.length; data = await still(); if (Math.abs(data.length - had) < had * 0.01) break; console.log(`plate ${name} ${line}${col}: ${had} then ${data.length} characters, again`) }
        const file = cols * lines === 1 ? `plate-${name}.png` : `plate-${name}-${line}${col}.png`
        await Bun.write(join(shotDir, file), Buffer.from(data, "base64"))
        tiles.push({ file, rect: part })
      }
      if (away) { await setLens(back); await sleep(120); if (lastFrame) keep(lastFrame.data, now()); blind = Date.now() / 1000 }
      shot.plates[name] = { file: `plate-${name}.png`, t, scale, rect, ...(tiles.length > 1 ? { tiles } : {}) }
    },
    /** A short pause a person makes: reading, deciding. Never a wait for the page. */
    beat(ms: number) { return sleep(Math.min(ms, 1500) * pace) },
    /** Slows the page's own motion `rate` times, and the hand with it, so that a slow computer still films every step: the film plays the part `rate` times faster.
     *  Only what the page animates through the browser (styles, Web Animations); what waits for the computer takes as long as it takes. */
    async slow(rate: number) {
      await cdp.send("Animation.enable").catch(() => {})
      await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 / rate })
      pace = (o.pace ?? 1) * rate
      shot?.rates.push([now(), rate])
    },
    /** Gives an app's window its own look back (the lens shows in the window itself), for a picture taken of the screen. */
    rest() { return cdp.send("Emulation.clearDeviceMetricsOverride") },
    // closing a browser reached over cdp only lets go of it
    async close() { await cdp.send("Page.stopScreencast").catch(() => {}); if (o.cdp) { await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 }).catch(() => {}); await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => {}) } await browser.close() },
  }
  if (o.url) await page.goto(o.url)
  await page.waitForLoadState("networkidle").catch(() => {})
  await put(pointer.x, pointer.y)
  return cam
}
