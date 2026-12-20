import { describe, expect, test } from "bun:test"
import {
  HTML_POLICY,
  artifactKind,
  blobType,
  htmlDocument,
  inlinePageImages,
  pageImageRefs,
  resolveImageRef,
  textOf,
} from "../src/artifacts/artifact.ts"

describe("artifact kinds", () => {
  test("the previewable types, by extension and whatever the case; nothing else", () => {
    expect(
      ["a/b.md", "R.MARKDOWN", "x.html", "x.htm", "p.svg", "p.PNG", "p.jpeg", "p.webp", "d.pdf"].map(artifactKind),
    ).toEqual(["md", "md", "html", "html", "svg", "image", "image", "image", "pdf"])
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
    const withDoctype = htmlDocument("<!DOCTYPE html><html><script>x()</script></html>")
    expect(withDoctype.startsWith('<!DOCTYPE html><meta http-equiv="Content-Security-Policy"')).toBe(true)
    expect(withDoctype.indexOf(HTML_POLICY)).toBeLessThan(withDoctype.indexOf("<script>"))
    const bare = htmlDocument("<script>x()</script>")
    expect(bare.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true)
  })

  test("the policy loads nothing from the network and allows no script", () => {
    expect(HTML_POLICY).toContain("default-src 'none'")
    expect(HTML_POLICY).not.toMatch(/script-src|https?:|\*/)
  })
})

describe("file bytes", () => {
  test("base64 decodes as utf-8 text", () => {
    expect(textOf(Buffer.from("héllo ✓", "utf8").toString("base64"))).toBe("héllo ✓")
  })
})

describe("html preview images", () => {
  const page = [
    '<img src="01.jpg" alt="one">',
    "<img alt='two' src='shots/02.png'>",
    '<img src="gone.webp" alt="missing">',
    '<img src="https://example.com/x.png" alt="remote">',
    '<img src="../../etc/secret.png" alt="escape">',
    '<img src="/abs.png"><img src="//host/x.png"><img src="data:image/png;base64,AA==">',
    '<img data-src="lazy.png" src=bare.gif><img src="notes.txt">',
  ].join("")

  test("relative images resolve beside the page; remote, absolute, escaping and non-image refs do not", () => {
    expect([...pageImageRefs(page, "out/report.html")]).toEqual([
      ["01.jpg", "out/01.jpg"],
      ["shots/02.png", "out/shots/02.png"],
      ["gone.webp", "out/gone.webp"],
      ["bare.gif", "out/bare.gif"],
    ])
    expect(resolveImageRef("a/b/r.html", "../img/x%20y.svg?v=2#z")).toBe("a/img/x y.svg")
    expect(resolveImageRef("r.html", "../x.png")).toBeNull()
  })

  test("only images that were read are swapped for data URLs; the rest keep src and alt", () => {
    const url = "data:image/jpeg;base64,AA=="
    const out = inlinePageImages(page, new Map([["01.jpg", url]]))
    expect(out).toContain(`<img src="${url}" alt="one">`)
    expect(out).toContain('<img src="gone.webp" alt="missing">')
    expect(out).toContain('src="https://example.com/x.png"')
    expect(HTML_POLICY).toContain("img-src data:")
  })
})
