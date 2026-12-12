import { afterEach, expect, test } from "bun:test"
import type { ViewportSnapshot } from "@gespenst/core/headless"
import type { RenderMetrics } from "../src/ghostty/protocol.ts"
import { GhosttyRenderer } from "../src/ghostty/renderer.ts"

const metrics: RenderMetrics = {
  width: 160,
  height: 80,
  cellWidth: 10,
  cellHeight: 20,
  charWidth: 10,
  charHeight: 16,
  fontSize: 14,
  fontFamily: "monospace",
  fontWeight: 400,
  fontWeightBold: 700,
  letterSpacing: 0,
  devicePixelRatio: 2,
}

const paper = { r: 250, g: 249, b: 245 }

const frame: ViewportSnapshot = {
  cols: 16,
  rows: 1,
  dirty: "full",
  viewportRows: [{ y: 0, text: "", cells: [], wrapped: false, wrapContinuation: false, selection: null }],
  cursor: { x: null, y: null, visible: false, blinking: false, passwordInput: false, wideTail: false, style: "block" },
  colors: { foreground: { r: 26, g: 25, b: 23 }, background: paper, cursor: null, palette: [] },
}

type Device = ReturnType<typeof fakeDevice>

function fakeDevice() {
  let lose = () => {}
  const lost = new Promise<void>((resolve) => {
    lose = resolve
  })
  const clears: Array<{ r: number; a: number }> = []
  return {
    lose,
    clears,
    lost,
    createShaderModule: () => ({}),
    createRenderPipeline: () => ({}),
    createBuffer: () => ({ destroy() {} }),
    createCommandEncoder: () => ({
      beginRenderPass(desc: { colorAttachments: Array<{ clearValue: { r: number; a: number } }> }) {
        clears.push(desc.colorAttachments[0]!.clearValue)
        return { setPipeline() {}, setVertexBuffer() {}, draw() {}, end() {} }
      },
      finish: () => ({}),
    }),
    queue: { writeBuffer() {}, submit() {} },
    destroy() {},
  }
}

const devices: Device[] = []
let adapterGone = false
const realGpu = Object.getOwnPropertyDescriptor(navigator, "gpu")
Object.defineProperty(navigator, "gpu", {
  configurable: true,
  value: {
    getPreferredCanvasFormat: () => "bgra8unorm",
    requestAdapter: async () =>
      adapterGone
        ? null
        : {
            requestDevice: async () => {
              const d = fakeDevice()
              devices.push(d)
              return d
            },
          },
  },
})
afterEach(() => {
  if (realGpu) Object.defineProperty(navigator, "gpu", realGpu)
  else Reflect.deleteProperty(navigator, "gpu")
})

const fills: string[] = []
const ctx2d = () => ({
  fillStyle: "",
  globalAlpha: 1,
  font: "",
  textBaseline: "ideographic",
  textAlign: "left",
  clearRect() {},
  fillRect() {
    fills.push(this.fillStyle)
  },
  fillText() {},
  save() {},
  restore() {},
})
const canvas = (kind: "webgpu" | "2d") => ({
  width: 1,
  height: 1,
  getContext: (want: string) =>
    want === kind
      ? kind === "webgpu"
        ? { configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) }
        : ctx2d()
      : null,
  addEventListener() {},
  removeEventListener() {},
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test("a lost GPU device is replaced and the background repainted; with no GPU left it falls back to canvas 2D", async () => {
  const surfaces = [canvas("webgpu"), canvas("2d"), canvas("2d")] as unknown as OffscreenCanvas[]
  const renderer = await GhosttyRenderer.create(surfaces, canvas("2d") as unknown as OffscreenCanvas, metrics, paper)
  const changes: number[] = []
  renderer.onSurfaceChange((i) => changes.push(i))
  try {
    renderer.render(frame)
    expect(renderer.backend).toBe("webgpu")

    devices[0]!.lose()
    await settle()
    expect(devices).toHaveLength(2)
    expect(devices[1]!.clears.at(-1)?.r).toBeCloseTo(paper.r / 255)
    expect(changes).toEqual([])

    adapterGone = true
    fills.length = 0
    devices[1]!.lose()
    await settle()
    expect(renderer.backend).toBe("canvas2d")
    expect(changes).toEqual([2])
    expect(fills).toContain(`rgb(${paper.r} ${paper.g} ${paper.b})`)
  } finally {
    renderer.dispose()
  }
})
