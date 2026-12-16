import { afterAll, afterEach, expect, test } from "bun:test"
import { KittyImages, placeholderDiacritics, resolvePlaceholder } from "../src/terminal/xterm/term-kitty.ts"

const apc = (body: string) => `\x1b_G${body}\x1b\\`
const decoded: Uint8Array[] = []
const realBitmap = globalThis.createImageBitmap
globalThis.createImageBitmap = (async (blob: Blob) => {
  decoded.push(new Uint8Array(await blob.arrayBuffer()))
  return { width: 20, height: 10, close() {} }
}) as unknown as typeof createImageBitmap
afterEach(() => {
  decoded.length = 0
})
afterAll(() => {
  globalThis.createImageBitmap = realBitmap
})

async function feed(
  text: string,
  step: number,
  ready: (store: KittyImages) => boolean = () => true,
): Promise<KittyImages> {
  const { promise, resolve } = Promise.withResolvers<void>()
  const store: KittyImages = new KittyImages(() => {
    if (ready(store)) resolve()
  })
  const bytes = new TextEncoder().encode(text)
  for (let i = 0; i < bytes.length; i += step) store.push(bytes.subarray(i, i + step))
  if (ready(store)) resolve()
  await promise
  return store
}

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"
const stream = `text${apc(`a=t,f=100,i=7,m=1,q=2;${png.slice(0, 16)}`)}${apc(`m=0;${png.slice(16)}`)}${apc("a=p,U=1,i=7,c=4,r=2,q=2")}more`

test.each([1, 3, 7, stream.length])(
  "a chunked PNG transmit and its virtual placement survive any split of the stream (%p bytes at a time)",
  async (step) => {
    const store = await feed(stream, step, (s) => s.images.get(7)?.bitmap != null)
    expect(decoded.at(-1)).toEqual(Uint8Array.from(atob(png), (c) => c.charCodeAt(0)))
    const image = store.images.get(7)
    expect([image?.cols, image?.rows, image?.bitmap?.width]).toEqual([4, 2, 20])
  },
)

test("a delete by id forgets the image; an escape other than ST abandons the command", async () => {
  const store = await feed(
    `${apc("a=T,f=100,i=3,U=1,c=2,r=1;AAAA")}${apc("a=d,d=i,i=3")}\x1b_Ga=p,U=1,i=9,c=1\x1b[0m`,
    2,
  )
  expect(store.images.size).toBe(0)
})

test("placeholder cells take their row and column from diacritics, else continue the cell to their left", () => {
  const first = resolvePlaceholder(0x123456, placeholderDiacritics("\u{10EEEE}\u030D\u0305") ?? [], null)
  expect(first).toEqual({ id: 0x123456, row: 1, col: 0 })
  const bare = resolvePlaceholder(0x123456, placeholderDiacritics("\u{10EEEE}") ?? [], first)
  expect(bare).toEqual({ id: 0x123456, row: 1, col: 1 })
  expect(resolvePlaceholder(5, placeholderDiacritics("\u{10EEEE}\u0305\u0305\u030E") ?? [], null).id).toBe(0x02000005)
  expect(placeholderDiacritics("x\u0305")).toBeNull()
})

test.each([1, 9, 4096])(
  "cursor previews keep their origin across chunks and move without reupload (%p)",
  async (step) => {
    const data = `\x1b[3;11H${apc("a=T,t=d,f=100,c=4,r=2,q=2,i=41,m=1,C=1;AAAA")}${apc("m=0,q=2;AAAA")}`
    const store = await feed(data, step, (s) => !!s.images.get(41)?.bitmap)
    const draws: number[][] = []
    const ctx = {
      drawImage(_: unknown, ...args: number[]) {
        draws.push(args)
      },
    } as unknown as CanvasRenderingContext2D
    const write = (s: string) => store.push(new TextEncoder().encode(s))
    store.drawPlacements(ctx, 10, 20, 0)
    expect(draws).toEqual([[100, 50, 40, 20]])
    write(apc("a=d,d=i,i=41,q=2;"))
    expect(store.hasPlacements).toBe(false)
    write(`\x1b[1;2H${apc("a=p,i=41,c=4,r=2,C=1,q=2;")}`)
    store.drawPlacements(ctx, 10, 20, 1)
    expect(draws.at(-1)).toEqual([10, 30, 40, 20])
    write(apc("a=d,d=I,i=41,q=2;"))
    expect(store.images.size).toBe(0)
  },
)

test("a replay drops cursor previews but preserves placeholder images", async () => {
  const store = await feed(`${stream}\x1b[1;1H${apc("a=T,f=100,i=41,c=2,r=2,C=1;AAAA")}`, 2)
  expect(store.hasPlacements).toBe(true)
  store.resetCursorImages()
  expect([...store.images.keys()]).toEqual([7])
})
