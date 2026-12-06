import { describe, expect, test } from "bun:test"
import type { ViewportSnapshot } from "@gespenst/core"
import { renderViewportSnapshotHtml } from "../src/term-ghostty-cover.ts"

describe("term-ghostty-cover", () => {
  test("escapes viewport rows into an HTML snapshot with theme colors", () => {
    const snap: ViewportSnapshot = {
      cols: 20,
      rows: 2,
      dirty: "clean",
      viewportRows: [
        { y: 0, text: "<tag> & hi", cells: [], wrapped: false, wrapContinuation: false, selection: null },
        { y: 1, text: "", cells: [], wrapped: false, wrapContinuation: false, selection: null },
      ],
      cursor: { x: 0, y: 0, visible: true, blinking: false, passwordInput: false, wideTail: false, style: "block" },
      colors: {
        foreground: { r: 234, g: 231, b: 223 },
        background: { r: 20, g: 20, b: 19 },
        cursor: null,
        palette: [],
      },
    }
    expect(renderViewportSnapshotHtml(snap)).toBe(
      '<pre style="background:rgb(20,20,19);color:rgb(234,231,223)"><div><div>&lt;tag&gt; &amp; hi</div><div> </div></div></pre>',
    )
  })
})
