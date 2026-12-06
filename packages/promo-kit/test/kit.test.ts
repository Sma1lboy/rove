import { expect, test } from "bun:test"
import { classify, probe } from "../kit.ts"
import { parseArticleMarkdown } from "../src/article-md.ts"
import { xLength } from "../src/xcount.ts"

test("xLength follows X weighting: CJK 2, URL 23, emoji 2", () => {
  expect(xLength("hello")).toBe(5)
  expect(xLength("你好")).toBe(4)
  expect(xLength("see https://rove.run/docs?a=1 now")).toBe(4 + 23 + 4)
  expect(xLength("👍🏽")).toBe(2)
  expect(xLength("中".repeat(140))).toBe(280)
})

test("probe reads mvhd duration and codec inside moov only", () => {
  const box = (type: string, body: Uint8Array) => {
    const b = new Uint8Array(8 + body.length)
    new DataView(b.buffer).setUint32(0, b.length)
    b.set(new TextEncoder().encode(type), 4)
    b.set(body, 8)
    return b
  }
  const mvhd = new Uint8Array(100)
  new DataView(mvhd.buffer).setUint32(12, 1000)
  new DataView(mvhd.buffer).setUint32(16, 42500)
  const cat = (...a: Uint8Array[]) => Uint8Array.from(a.flatMap((x) => [...x]))
  const mdat = box("mdat", new TextEncoder().encode("hvc1 noise in media data"))
  const moov = box("moov", cat(box("mvhd", mvhd), box("stsd", new TextEncoder().encode("....avc1"))))
  expect(probe(cat(box("ftyp", new Uint8Array(8)), mdat, moov))).toEqual({ duration: 42.5, codec: "avc1" })
  expect(probe(mdat)).toBeNull()
})

test("classify takes mp4 videos and common images, and refuses the rest", () => {
  expect(classify("a/clip.MP4")).toEqual({ kind: "video", mime: "video/mp4" })
  expect(classify("card.png")).toEqual({ kind: "image", mime: "image/png" })
  expect(classify("photo.JPEG")).toEqual({ kind: "image", mime: "image/jpeg" })
  expect(classify("notes.pdf")).toBeNull()
  expect(classify("clip.mov")).toBeNull()
})

test("parseArticleMarkdown splits headings, images, quotes, and fenced code blocks", () => {
  const md = [
    "**Stop putting your agent inside the sandbox.**",
    "",
    "![diptych](01.png)",
    "",
    "## 1. Why it breaks",
    "",
    "- **First:** `code` and [Rove](https://rove.run)",
    "",
    "> Keep keys outside.",
    "",
    "```bash",
    "rove api add --sandbox e2b",
    "```",
  ].join("\n")
  const blocks = parseArticleMarkdown(md, (src) => (src === "01.png" ? "slug/01.png" : undefined), "Sub")
  expect(blocks.map((b) => b.kind)).toEqual(["html", "image", "html", "code"])
  expect(blocks[0].kind === "html" && blocks[0].html).toContain("<em>Sub</em>")
  expect(blocks[1]).toEqual({ kind: "image", key: "slug/01.png", caption: "diptych" })
  expect(blocks[2].kind === "html" && blocks[2].html).toContain('<a href="https://rove.run">Rove</a>')
  expect(blocks[2].kind === "html" && blocks[2].html).toContain("<blockquote>Keep keys outside.</blockquote>")
  expect(blocks[3]).toEqual({ kind: "code", lang: "bash", code: "rove api add --sandbox e2b" })
})
