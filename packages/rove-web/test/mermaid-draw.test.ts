import { describe, expect, test } from "bun:test"
import mermaid from "mermaid"
import { diagramColors } from "../src/transcript/mermaid/mermaid-colors.ts"
import { type Drawn, drawingStore, workerDraw } from "../src/transcript/mermaid/mermaid-draw.ts"
import { drawWith, reasonOf } from "../src/transcript/mermaid/mermaid-render.ts"

Reflect.set(globalThis, "window", globalThis)

const colors = diagramColors((name) => (name === "paper" ? [250, 249, 245] : [184, 83, 47]), false)
const order = (source: string, maxSource = 10_000) => ({ source, colors, maxSource })
const svgOf = (src: string) => decodeURIComponent(src.slice(src.indexOf(",") + 1))
const refused = (source: string, maxSource?: number) =>
  drawWith(mermaid, order(source, maxSource)).then(() => "drawn", reasonOf)

describe("drawing a diagram", () => {
  test("a picture has its own size and paper, so it can stand alone in an <img>", async () => {
    const { src, width, height } = await drawWith(mermaid, order("flowchart LR\n A[开始] --> B"))
    const root = svgOf(src).slice(0, 400)
    expect(root).toContain(`width="${width}" height="${height}"`)
    expect(root).toContain("background:#faf9f5")
  })

  test("what cannot be drawn says why in one line: bad syntax, too long, too many edges", async () => {
    expect(await refused("flowchart LR\n A -->")).toBe("Expected a node id, got the end of the text (line 2)")
    expect(await refused("hello")).not.toBe("drawn")
    expect(await refused(`flowchart LR\n%% ${"x".repeat(200)}\n A-->B`, 100)).not.toBe("drawn")
    const left = Array.from({ length: 30 }, (_, i) => `a${i}`).join(" & ")
    expect(await refused(`flowchart LR\n ${left} --> ${left.replaceAll("a", "b")}`)).not.toBe("drawn")
  })

  test("a diagram cannot lift the limits or the strict mode from its own text", async () => {
    const lift =
      '%%{init: {"maxTextSize": 999999, "limits": {"maxSourceLength": 999999}, "securityLevel": "loose"}}%%\n'
    expect(await refused(`${lift}flowchart LR\n%% ${"x".repeat(300)}\n A-->B`, 200)).not.toBe("drawn")
    const { src } = await drawWith(
      mermaid,
      order(`${lift}flowchart LR\n A["<script>x()</script>hi"] --> B\n click A "javascript:x()"`),
    )
    expect(svgOf(src)).not.toMatch(/<script|javascript:|<foreignObject/i)
  })
})

class FakeWorker {
  static made: FakeWorker[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  ended = false
  constructor(
    private readonly answers: boolean,
    private readonly loads = true,
  ) {
    FakeWorker.made.push(this)
  }
  postMessage(ask: { file?: string; id?: number }) {
    if (ask.file) this.loads && queueMicrotask(() => this.onmessage?.({ data: { ready: true } }))
    else if (this.answers) queueMicrotask(() => this.onmessage?.({ data: { id: ask.id, drawing: { src: "ok" } } }))
  }
  terminate() {
    this.ended = true
  }
}

test("a drawing that never ends is stopped, and the next one gets a new worker", async () => {
  FakeWorker.made = []
  const start = () => new FakeWorker(FakeWorker.made.length > 0) as unknown as Worker
  const draw = await workerDraw("/m.js", start, () => "too slow", 5)
  expect(await draw(order("loops"))).toEqual({ error: "too slow", passing: true })
  expect(FakeWorker.made[0]?.ended).toBe(true)
  expect(await draw(order("fine"))).toMatchObject({ drawing: { src: "ok" } })
  expect(FakeWorker.made).toHaveLength(2)
})

test("drawing code that never arrives is given up on, and its worker is ended", async () => {
  FakeWorker.made = []
  const start = () => new FakeWorker(true, false) as unknown as Worker
  await expect(workerDraw("/m.js", start, () => "too slow", 5, 5)).rejects.toThrow("too slow")
  expect(FakeWorker.made[0]?.ended).toBe(true)
})

test("a slow diagram is drawn again when asked, a mistake is not, and big pictures push old ones out", async () => {
  const asked: string[] = []
  const big = "x".repeat(9_000_000)
  const store = drawingStore(async () => async ({ source }): Promise<Drawn> => {
    asked.push(source)
    if (source === "slow") return { error: "too slow", passing: true }
    if (source === "wrong") return { error: "line 2" }
    return { drawing: { src: big, width: 1, height: 1 } }
  })
  for (const source of ["slow", "slow", "wrong", "wrong"]) await store.draw(source, colors)
  expect(asked).toEqual(["slow", "slow", "wrong"])
  for (const source of ["a", "b", "c"]) await store.draw(source, colors)
  expect(["a", "b", "c"].map((source) => store.kept(source, colors) !== null)).toEqual([false, true, true])
})

test("the same source is drawn once, one at a time, and a failed download is tried again", async () => {
  let opened = 0
  let running = 0
  const drawn: string[] = []
  const store = drawingStore(async () => {
    opened++
    if (opened === 1) throw new Error("offline")
    return async ({ source }): Promise<Drawn> => {
      expect(++running).toBe(1)
      await Promise.resolve()
      running--
      drawn.push(source)
      return { drawing: { src: source, width: 1, height: 1 } }
    }
  })
  expect(await store.draw("a", colors)).toEqual({ error: "offline", passing: true })
  expect(store.kept("a", colors)).toBeNull()
  await Promise.all([store.draw("a", colors), store.draw("a", colors), store.draw("b", colors)])
  expect(drawn).toEqual(["a", "b"])
  expect(store.kept("a", colors)).toMatchObject({ drawing: { src: "a" } })
})
