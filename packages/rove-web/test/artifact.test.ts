import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { HTML_POLICY, artifactKind, blobType, htmlDocument, textOf } from "../src/artifacts/artifact.ts"
import { fileChanges, fileLooked, fileShown, rereadEvery, seeFile } from "../src/artifacts/live-reload.ts"
import { notLoadedNames, pageSaid, resolveRef, svgIsLive, svgPage } from "../src/artifacts/page-bundle.ts"

describe("artifact kinds", () => {
  test("the previewable types, by extension and whatever the case; nothing else", () => {
    expect(
      ["a/b.md", "R.MARKDOWN", "x.html", "x.htm", "p.svg", "p.PNG", "p.jpeg", "p.webp", "d.pdf", "f.mmd"].map(
        artifactKind,
      ),
    ).toEqual(["md", "md", "html", "html", "svg", "image", "image", "image", "pdf", "mermaid"])
    expect(["a.csv", "A.TSV", "a.json", "a.jsonc", "a.jsonl", "a.ndjson", "a.geojson"].map(artifactKind)).toEqual([
      "table",
      "table",
      ...Array(5).fill("json"),
    ])
    expect(["a.ts", "README", "dir.v2/file", "x.md.bak", "."].map(artifactKind)).toEqual([null, null, null, null, null])
  })

  test("a blob's type comes from the path, so a reply cannot make an image a page", () => {
    expect(blobType("image", "a.jpg")).toBe("image/jpeg")
    expect(blobType("image", "a.gif")).toBe("image/gif")
    expect(blobType("svg", "a.svg")).toBe("image/svg+xml")
    expect(blobType("pdf", "a.pdf")).toBe("application/pdf")
  })
})

describe("html preview document", () => {
  test("the policy comes before any content, after a doctype that must stay first", () => {
    const withDoctype = htmlDocument("<!DOCTYPE html><html><script>x()</script></html>", undefined, HTML_POLICY)
    expect(withDoctype.startsWith('<!DOCTYPE html><meta http-equiv="Content-Security-Policy"')).toBe(true)
    expect(withDoctype.indexOf(HTML_POLICY)).toBeLessThan(withDoctype.indexOf("<script>"))
    const bare = htmlDocument("<script>x()</script>", undefined, HTML_POLICY)
    expect(bare.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true)
  })

  test("the policy loads nothing from the network and allows no script", () => {
    expect(HTML_POLICY).toContain("default-src 'none'")
    expect(HTML_POLICY).not.toMatch(/script-src|https?:|\*/)
  })

  test("without scripts, tags that connect despite the policy are inert", () => {
    const hints =
      '<link rel=preconnect href=//x.test title=stylesheet><LINK/rel=dns-prefetch href=//y><iframe srcdoc="&lt;link>"></iframe>'
    expect(htmlDocument(hints, "light", HTML_POLICY)).not.toMatch(/<(link|iframe)\b/i)
    expect(htmlDocument("<linked-list>", "light", HTML_POLICY)).toContain("<linked-list>")
  })
})

describe("file bytes", () => {
  test("base64 decodes as utf-8 text", () => {
    expect(textOf(Buffer.from("héllo ✓", "utf8").toString("base64"))).toBe("héllo ✓")
  })
})

test("a reference resolves beside its page and never above the worktree", () => {
  expect(resolveRef("a/b/r.html", "../img/x%20y.svg?v=2#z")).toBe("a/img/x y.svg")
  for (const ref of [
    "../../x.png",
    "%2e%2e/%2e%2e/x.png",
    "/abs.png",
    "//host/x.png",
    "\\\\host\\x.js",
    "file:///etc/x.js",
  ])
    expect(resolveRef("a/r.html", ref)).toBeNull()
})

describe("the page's frame", () => {
  test("only known fields of the right type come through, and our own origin is dropped from names", () => {
    expect(pageSaid({ rove: "widget", ready: true }, "http://h")).toBeNull()
    expect(pageSaid("x", "http://h")).toBeNull()
    expect(pageSaid({ rove: "page", scroll: "9", blocked: { a: 1 }, ready: 1 }, "http://h")).toEqual({
      ready: false,
      shown: false,
      refused: false,
      place: null,
      blocked: null,
    })
    const place = { "": [9, 0], "html > :nth-child(2)": [40, 0] }
    expect(pageSaid({ rove: "page", scroll: 9, place }, "http://h")?.place as unknown).toEqual(place)
    expect(pageSaid({ rove: "page", scroll: 9 }, "http://h")?.place).toEqual({ "": [9, 0] })
    expect(pageSaid({ rove: "page", place: { [`a${"b".repeat(400)}`]: [1, 0] } }, "http://h")?.place).toBeNull()
    expect(pageSaid({ rove: "page", blocked: "http://h/data.json" }, "http://h")?.blocked).toBe("data.json")
    expect(pageSaid({ rove: "page", blocked: "javascript:x" }, "http://h")?.blocked).toBeNull()
    expect(pageSaid({ rove: "page", blocked: `https://${"x".repeat(900)}` }, "http://h")?.blocked?.length).toBe(200)
    expect(notLoadedNames(["./a.css", "b.js"], ["a.css"])).toEqual(["a.css", "b.js"])
  })

  test("the frame file allows exactly its own first script", async () => {
    const frame = await Bun.file(new URL("../public/artifact-frame.html", import.meta.url)).text()
    const guard = /id="guard">([\s\S]*?)<\/script>/.exec(frame)?.[1] ?? ""
    expect(frame).toContain(`"sha256-${createHash("sha256").update(guard).digest("base64")}"`)
  })

  test("an SVG with scripts, handlers, hover or tooltips opens as a page; a drawing stays an image", () => {
    expect(svgIsLive('<svg><rect onclick="x()"/></svg>')).toBe(true)
    expect(svgIsLive("<svg><circle><title>9</title></circle></svg>")).toBe(true)
    expect(svgIsLive('<svg><path d="M0 0"/></svg>')).toBe(false)
    expect(svgPage('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "b">]><svg/>')).toEndWith("</style><svg/>")
  })

  test("a larger page is read again less often", () => {
    expect(rereadEvery(10, 1)).toBe(2_000)
    expect(rereadEvery(5 * 1024 * 1024, 1)).toBeGreaterThan(60_000)
    expect(rereadEvery(10, 60)).toBe(12_000)
  })

  test("a file that changed between its text and the first look is read again, and settles", () => {
    fileShown("t", "a.md", "v1")
    fileLooked("t", "a.md", "v2", 10)
    expect(fileChanges("t", "a.md")).toBe(1)
    fileShown("t", "a.md", "v2")
    fileLooked("t", "a.md", "v2", 10)
    expect(fileChanges("t", "a.md")).toBe(1)
    fileLooked("t", "late.md", "v2", 10)
    fileShown("t", "late.md", "v1")
    fileLooked("t", "late.md", "v2", 10)
    expect(fileChanges("t", "late.md")).toBe(1)
    fileShown("t", "both.md", "v1")
    fileShown("t", "both.md", "v2")
    fileLooked("t", "both.md", "v2", 10)
    expect(fileChanges("t", "both.md")).toBe(1)
    fileShown("t", "older-rove.md", undefined)
    fileLooked("t", "older-rove.md", "v2", 10)
    expect(fileChanges("t", "older-rove.md")).toBe(1)
    fileShown("t", "older-rove.md", undefined)
    fileLooked("t", "older-rove.md", "v2", 10)
    expect(fileChanges("t", "older-rove.md")).toBe(1)
    fileShown("t", "gone.md", null)
    fileLooked("t", "gone.md", "v1", 10)
    expect(fileChanges("t", "gone.md")).toBe(1)
  })

  test("a file is read again when it changes, goes or comes back, and a large one not at every write", () => {
    const first = seeFile(undefined, "v1", 10, 0)
    expect(first.changes).toBe(0)
    expect(seeFile(first, "v1", 10, 9_000)).toBe(first)
    const second = seeFile(first, "v2", 10_000_000, 9_000)
    expect(second.changes).toBe(1)
    expect(seeFile(second, "v3", 10_000_000, 11_000)).toBe(second)
    expect(seeFile(second, "v3", 10_000_000, 69_000).changes).toBe(2)
    const gone = seeFile(second, "gone", 0, 11_000)
    expect(gone.changes).toBe(2)
    expect(seeFile(gone, "v2", 10_000_000, 12_000).changes).toBe(3)
  })
})
