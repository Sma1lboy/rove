import { describe, expect, test } from "bun:test"
import type { RenderCell } from "@gespenst/core"
import {
  type LinkViewportLike,
  attachGhosttyLinks,
  findGhosttyLinkAt,
} from "../src/terminal/ghostty/term-ghostty-links.ts"

const PLAIN_STYLE = {
  bold: false,
  italic: false,
  faint: false,
  blink: false,
  inverse: false,
  invisible: false,
  strikethrough: false,
  overline: false,
  underline: 0,
}

function makeRow(
  text: string,
  opts?: { wrapContinuation?: boolean; underline?: number; osc8?: { start: number; end: number; uri: string } },
): LinkViewportLike["rows"][number] {
  const cells: RenderCell[] = []
  for (let x = 0; x < text.length; x++) {
    const inOsc8 = opts?.osc8 && x >= opts.osc8.start && x < opts.osc8.end
    cells.push({
      x,
      text: text[x]!,
      width: "narrow",
      style: { ...PLAIN_STYLE, underline: opts?.underline ?? 0 },
      foreground: null,
      background: null,
      hyperlink: Boolean(inOsc8),
      hyperlinkUri: inOsc8 ? opts!.osc8!.uri : null,
      semanticContent: "output",
    })
  }
  return {
    cells,
    wrapContinuation: opts?.wrapContinuation ?? false,
  }
}

function onScreen(text: string) {
  const box = { left: 0, top: 0, width: 400, height: 20 }
  const canvas = { getBoundingClientRect: () => box }
  const element = {
    style: { cursor: "" },
    title: "",
    removeAttribute: () => {},
    querySelector: () => canvas,
    getBoundingClientRect: () => box,
  }
  const snap = { rows: [makeRow(text, { underline: 1 })] }
  const gterm = { element, geometry: { cols: 40, rows: 1 }, readBuffer: async () => snap }
  const el = new EventTarget()
  const opened: string[] = []
  const links = attachGhosttyLinks(
    el as unknown as HTMLElement,
    gterm as unknown as Parameters<typeof attachGhosttyLinks>[1],
    (uri) => opened.push(uri),
    () => false,
  )
  const mouse = (type: string) => Object.assign(new Event(type), { clientX: 105, clientY: 10, button: 0, buttons: 0 })
  return { el, links, opened, mouse, element }
}

describe("term-ghostty-links", () => {
  test("detects OSC 8 hyperlink spans directly from Ghostty buffer cell metadata", () => {
    const vp: LinkViewportLike = {
      cols: 40,
      rows: [makeRow("see Ghostty docs here", { osc8: { start: 4, end: 16, uri: "https://ghostty.org/docs" } })],
    }
    expect(findGhosttyLinkAt(vp, 8, 0)).toEqual({
      uri: "https://ghostty.org/docs",
      startX: 4,
      startY: 0,
      endX: 16,
      endY: 0,
    })
    expect(findGhosttyLinkAt(vp, 1, 0)).toBeNull()
  })

  test("ignores unsafe non-http(s) OSC 8 URIs", () => {
    const vp: LinkViewportLike = {
      cols: 30,
      rows: [makeRow("click me", { osc8: { start: 0, end: 8, uri: "javascript:alert(1)" } })],
    }
    expect(findGhosttyLinkAt(vp, 2, 0)).toBeNull()
  })

  test("detects plain URLs including soft-wrapped multi-line URLs", () => {
    const vp: LinkViewportLike = {
      cols: 24,
      rows: [makeRow("open https://example.com"), makeRow("/very/long/path here", { wrapContinuation: true })],
    }
    expect(findGhosttyLinkAt(vp, 3, 1)).toEqual({
      uri: "https://example.com/very/long/path",
      startX: 5,
      startY: 0,
      endX: 15,
      endY: 1,
    })
    expect(findGhosttyLinkAt(vp, 18, 1)).toBeNull()
  })

  test("a link under a still pointer survives a repaint and opens on click", async () => {
    const { el, links, opened, mouse } = onScreen("see https://example.com/pr now")

    el.dispatchEvent(mouse("mousemove"))
    await Bun.sleep(0)
    links.invalidate()
    el.dispatchEvent(mouse("click"))

    expect(opened).toEqual(["https://example.com/pr"])
    links.dispose()
  })

  test("a tapped link does not stay underlined, whether or not the terminal was read before the tap", async () => {
    const { el, links, opened, mouse, element } = onScreen("see https://example.com/pr now")
    const tap = async () => {
      el.dispatchEvent(Object.assign(mouse("pointerdown"), { pointerType: "touch" }))
      el.dispatchEvent(mouse("mousemove"))
      el.dispatchEvent(mouse("click"))
      await Bun.sleep(0)
    }

    await tap()
    expect(opened).toHaveLength(1)
    expect(element.style.cursor).toBe("")
    await tap()
    expect(opened).toHaveLength(2)
    expect(element.style.cursor).toBe("")
    links.invalidate()
    await Bun.sleep(0)
    expect(element.style.cursor).toBe("")
    links.dispose()
  })

  test("a click that comes before the link was recognised opens the link that was clicked", async () => {
    const { el, links, opened, mouse } = onScreen("see https://example.com/pr now")

    el.dispatchEvent(mouse("mousemove"))
    el.dispatchEvent(mouse("pointerdown"))
    el.dispatchEvent(mouse("click"))
    el.dispatchEvent(Object.assign(mouse("mousemove"), { clientX: 15 }))
    await Bun.sleep(0)

    expect(opened).toEqual(["https://example.com/pr"])
    links.dispose()
  })

  test("a tap opens the link though a phone sends no mouse moves, and a tap beside one opens nothing", async () => {
    const { el, links, opened, mouse } = onScreen("see https://example.com/pr now")
    const tap = async (clientX: number) => {
      el.dispatchEvent(Object.assign(mouse("pointerdown"), { pointerType: "touch", clientX }))
      el.dispatchEvent(Object.assign(mouse("click"), { clientX }))
      await Bun.sleep(0)
    }

    await tap(15)
    expect(opened).toEqual([])
    links.invalidate()
    await tap(105)
    expect(opened).toEqual(["https://example.com/pr"])
    links.invalidate()
    await tap(15)
    expect(opened).toEqual(["https://example.com/pr"])
    links.dispose()
  })
})
