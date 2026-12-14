import { beforeAll, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { type CoreTerminal, createCoreRuntime } from "@gespenst/core/headless"
import { type ImageEvent, ImageFilter, ghosttyVisibleRuns } from "../src/ghostty/images.ts"

const dist = dirname(createRequire(import.meta.url).resolve("@gespenst/core/ghostty-vt.wasm"))
let runtime: Awaited<ReturnType<typeof createCoreRuntime>>
beforeAll(async () => {
  runtime = await createCoreRuntime({
    wasm: new WebAssembly.Module(readFileSync(join(dist, "ghostty-vt.wasm"))),
    callbacksWasm: new WebAssembly.Module(readFileSync(join(dist, "ghostty-callbacks.wasm"))),
  })
})

const CELL = { w: 8, h: 16 }

function rig(cols = 40, rows = 8) {
  const t: CoreTerminal = runtime.createTerminal({
    cols,
    rows,
    cellWidthPx: CELL.w,
    cellHeightPx: CELL.h,
    scrollbackLines: 100,
  })
  const events: ImageEvent[] = []
  const pixels: string[] = []
  const replies: string[] = []
  const filter = new ImageFilter({
    write: (b) => t.write(b),
    cursor: () => {
      const s = t.bufferState()
      return { x: s.cursorX, y: s.cursorY }
    },
    geometry: () => ({ cols, rows, cellWidthPx: CELL.w, cellHeightPx: CELL.h }),
    viewport: () => t.viewport(),
    reply: (text) => replies.push(text),
    emit: (e) => events.push(e),
    pixels: (key) => pixels.push(key),
  })
  const feed = (text: string, step = text.length) => {
    const bytes = new TextEncoder().encode(text)
    for (let i = 0; i < bytes.length; i += step) filter.write(bytes.subarray(i, i + step))
  }
  const runs = () => ghosttyVisibleRuns(t.viewport())
  const lines = () => t.viewport().viewportRows.map((r) => r.text.replace(/\u{10EEEE}[̀-\u{1d244}]*/gu, "#").trimEnd())
  const cursor = () => [t.bufferState().cursorX, t.bufferState().cursorY]
  return { t, events, pixels, replies, feed, runs, lines, cursor }
}

const apc = (body: string) => `\x1b_G${body}\x1b\\`
const rgb = (w: number, h: number) => Buffer.from(new Uint8Array(w * h * 3).fill(200)).toString("base64")
const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

describe("kitty graphics", () => {
  test("a query leaves the screen alone and is not answered twice (the daemon answers it)", () => {
    const r = rig()
    r.feed(`hi${apc("i=31,s=1,v=1,a=q,t=d,f=24;AAAA")}`)
    expect(r.replies).toEqual([])
    expect(r.lines()[0]).toBe("hi")
    expect(r.pixels).toEqual([])
  })

  test("errors are reported, and q=2 keeps them quiet", () => {
    const r = rig()
    r.feed(apc("i=5,a=t,f=24,s=4,v=4;AAAA"))
    r.feed(apc("i=6,a=t,t=f;AAAA"))
    r.feed(apc("i=7,a=t,q=2,t=f;AAAA"))
    expect(r.replies).toEqual([
      "\x1b_Gi=5;ENODATA:insufficient image data\x1b\\",
      "\x1b_Gi=6;EBADF:only direct transmission is supported\x1b\\",
    ])
  })

  test.each([1, 5, 4096])(
    "a=T without an id lands at the cursor and moves it past the image (%p bytes at a time)",
    (step) => {
      const r = rig()
      r.feed(`7 kitty    ${apc(`f=100,a=T,c=12,r=2;${PNG_1x1}`)}after`, step)
      expect(r.replies).toEqual([])
      expect(r.lines().slice(0, 2)).toEqual(["7 kitty    ############", "           ############after"])
      expect(r.runs().map(({ x, y, len, row, col }) => ({ x, y, len, row, col }))).toEqual([
        { x: 11, y: 0, len: 12, row: 0, col: 0 },
        { x: 11, y: 1, len: 12, row: 1, col: 0 },
      ])
      const place = r.events.find((e) => e.type === "place")
      expect(place?.type === "place" && [place.box.cols, place.box.rows, place.box.dw, place.box.dh]).toEqual([
        12, 2, 12, 2,
      ])
    },
  )

  test("without c and r the image takes as many cells as its pixels need", () => {
    const r = rig()
    r.feed(apc(`a=T,f=24,s=20,v=20;${rgb(20, 20)}`))
    expect(r.runs().map((x) => x.len)).toEqual([3, 3])
    expect(r.cursor()).toEqual([3, 1])
  })

  test("C=1 leaves the cursor where it was", () => {
    const r = rig()
    r.feed(`\x1b[3;5H${apc(`a=T,f=24,s=16,v=32,C=1,i=9;${rgb(16, 32)}`)}x`)
    expect(r.replies).toEqual(["\x1b_Gi=9;OK\x1b\\"])
    expect(r.lines()[2]).toBe("    x#")
    expect(r.lines()[3]).toBe("    ##")
  })

  test("chunked transmission with m=1 and a later a=p by id", () => {
    const r = rig()
    const data = rgb(8, 16)
    r.feed(
      `${apc(`a=t,f=24,s=8,v=16,i=4,m=1;${data.slice(0, 100)}`)}${apc(`m=1;${data.slice(100, 200)}`)}${apc(`m=0;${data.slice(200)}`)}`,
      7,
    )
    expect(r.replies).toEqual(["\x1b_Gi=4;OK\x1b\\"])
    expect(r.runs()).toEqual([])
    r.feed(apc("a=p,i=4,p=2"))
    expect(r.replies.at(-1)).toBe("\x1b_Gi=4,p=2;OK\x1b\\")
    expect(r.runs().length).toBe(1)
  })

  test("kitten icat's chunks: the last one repeats a=T and carries no m", () => {
    const r = rig()
    const data = rgb(8, 16)
    r.feed(`${apc(`a=T,q=2,f=24,s=8,v=16,c=2,r=1,m=1;${data.slice(0, 100)}`)}${apc(`a=T,q=2;${data.slice(100)}`)}`)
    expect(r.replies).toEqual([])
    expect(r.runs().map(({ len }) => len)).toEqual([2])
  })

  test("placements scroll with the text and stay in scrollback", () => {
    const r = rig(20, 4)
    r.feed(`top\r\n${apc(`a=T,f=24,s=8,v=16,c=2,r=1;${rgb(8, 16)}`)}\r\n${"x\r\n".repeat(5)}`)
    expect(r.runs()).toEqual([])
    r.t.scrollLines(-10)
    expect(r.runs().map((x) => x.y)).toEqual([1])
  })

  test("deletes by id, by number, at the cursor, and everything", () => {
    const r = rig()
    r.feed(`${apc(`a=T,f=24,s=8,v=16,i=1;${rgb(8, 16)}`)}\r\n${apc(`a=T,f=24,s=8,v=16,I=7,q=1;${rgb(8, 16)}`)}\r\n`)
    const placed = r.events.filter((e) => e.type === "place").map((e) => (e.type === "place" ? e.id : 0))
    r.feed(apc("a=d,d=i,i=1"))
    expect(r.events.at(-1)).toEqual({ type: "drop", ids: [placed[0], 1] })
    r.feed(apc("a=d,d=N,I=7"))
    expect(r.events.slice(-2).map((e) => e.type)).toEqual(["drop", "forget"])
    r.feed(`\x1b[1;1H${apc(`a=T,f=24,s=8,v=16,C=1;${rgb(8, 16)}`)}`)
    const last = r.events.filter((e) => e.type === "place").at(-1)
    r.feed(apc("a=d,d=c"))
    expect(r.events.at(-1)).toEqual({ type: "drop", ids: [last?.type === "place" ? last.id : 0] })
  })

  test("a virtual placement for Unicode placeholders draws nothing by itself", () => {
    const r = rig()
    r.feed(apc(`a=T,U=1,i=3,f=24,s=8,v=16,c=4,r=2,q=2;${rgb(8, 16)}`))
    expect(r.events.at(-1)).toMatchObject({ type: "place", id: 3, box: { cols: 4, rows: 2, contain: true } })
    expect(r.runs()).toEqual([])
  })
})

describe("sixel and iTerm", () => {
  const sixel = `\x1bPq"1;1;16;12#1;2;100;0;0#1${"~".repeat(16)}-#1${"~".repeat(16)}\x1b\\`

  test("a sixel lands at the cursor and the cursor goes to the line below it", () => {
    const r = rig()
    r.feed(`8 sixel ${sixel}x`, 3)
    expect(r.lines().slice(0, 2)).toEqual(["8 sixel ##", "        x"])
    expect(r.pixels.length).toBe(1)
  })

  test("other DCS strings pass through", () => {
    const r = rig()
    r.feed("\x1bP$qm\x1b\\ok")
    expect(r.lines()[0]).toBe("ok")
    expect(r.pixels).toEqual([])
  })

  test("an inline iTerm image honours width and height in cells", () => {
    const r = rig()
    r.feed(`9 iterm ${`\x1b]1337;File=inline=1;width=12;height=2;preserveAspectRatio=0:${PNG_1x1}\x07`}x`, 9)
    expect(r.lines().slice(0, 2)).toEqual(["9 iterm ############", "        ############x"])
  })

  test("iTerm images that are not inline, and other OSC strings, are left alone", () => {
    const r = rig()
    r.feed(`\x1b]1337;File=name=eA==:${PNG_1x1}\x07\x1b]2;title\x07ok`)
    expect(r.lines()[0]).toBe("ok")
    expect(r.pixels).toEqual([])
  })

  test("an image wider than the terminal shrinks to fit it", () => {
    const r = rig(10, 8)
    r.feed(`\x1b]1337;File=inline=1;width=40;height=4;preserveAspectRatio=0:${PNG_1x1}\x1b\\`)
    expect(r.runs().every((x) => x.x + x.len <= 10)).toBe(true)
  })
})
