import { afterEach, describe, expect, test } from "bun:test"
import type { GhosttyTerminal } from "../src/ghostty/terminal.ts"
import { createGhosttyCover } from "../src/terminal/ghostty/term-ghostty-cover.ts"

const PNG = new Uint8Array([137, 80, 78, 71])
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })

function layer(display = "block") {
  return { width: 200, height: 100, style: { display }, getBoundingClientRect: () => rect(12, 30, 100, 50) }
}

describe("term-ghostty-cover", () => {
  const real = { document: globalThis.document, window: globalThis.window }
  afterEach(() => Object.assign(globalThis, real))

  test("covers a re-opened terminal with its own pixels, never the screen's text", async () => {
    const drawn: unknown[] = []
    const shot = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: (source: unknown) => drawn.push(source) }),
      toBlob: (done: (blob: Blob) => void) => done(new Blob([PNG])),
    }
    Object.assign(globalThis, { document: { createElement: () => shot }, window: globalThis })
    const hidden = layer("none")
    const layers = [hidden, layer(), layer()]
    const gterm = {
      element: { querySelectorAll: () => layers },
      readViewport: async () => ({
        viewportRows: [{ text: "Claude Code v2" }],
        colors: { foreground: { r: 1, g: 1, b: 1 }, background: { r: 0, g: 0, b: 0 } },
      }),
    } as unknown as GhosttyTerminal
    const host = { getBoundingClientRect: () => rect(10, 20, 300, 200) } as unknown as HTMLElement
    const cover = createGhosttyCover(gterm, host)
    cover.captureNow()
    await new Promise((done) => setTimeout(done))

    const html = cover.snapshot()
    expect(html).not.toContain("Claude Code")
    expect(html).toBe(
      `<img alt="" src="data:image/png;base64,${btoa(String.fromCharCode(...PNG))}" style="position:absolute;max-width:none;left:2px;top:10px;width:100px;height:50px">`,
    )
    expect([shot.width, shot.height]).toEqual([200, 100])
    expect(drawn).toEqual(layers.slice(1))
    cover.dispose()
  })
})
