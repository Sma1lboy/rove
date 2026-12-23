import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { blankBrowser, browserTabLabel, browserUrl, openUrl, renameUrlTab } from "../src/browser/browser-tabs.ts"
import { docAddress } from "../src/browser/browser-url.ts"
import { changedSpan } from "../src/editor/outside-change.ts"
import { passageQuote } from "../src/editor/passage.ts"
import { MarkdownRender } from "../src/transcript/markdown/markdown-render.tsx"

const SOURCE = `# Plan

First
second.

- one
- two

\`\`\`ts
a
\`\`\`

| h |
|---|
| c |
`

test("rendered blocks carry the source lines they came from, and only when asked", () => {
  const lines = (html: string) =>
    [...html.matchAll(/<(\w+)[^>]*data-lines="([^"]+)"/g)].map(([, tag, at]) => `${tag} ${at}`)
  expect(lines(renderToStaticMarkup(<MarkdownRender source={SOURCE} lines />))).toEqual([
    "h3 1-1",
    "p 3-4",
    "li 6-6",
    "li 7-7",
    "div 9-11",
    "th 13-13",
    "td 15-15",
  ])
  expect(lines(renderToStaticMarkup(<MarkdownRender source={SOURCE} />))).toEqual([])
})

test("a quote names the file and lines, then the passage", () => {
  expect(passageQuote("/d/计划.md", { from: 3, to: 4, text: "First\r\nsecond." })).toBe(
    "/d/计划.md:3-4\n> First\n> second.\n\n",
  )
  expect(passageQuote("/d/a.md", { from: 3, to: 3, text: "x" })).toBe("/d/a.md:3\n> x\n\n")
  expect(passageQuote("/d/a.md", { from: 3, to: 3, text: " \n " })).toBeNull()
})

test("text from disk replaces only the part that changed", () => {
  const apply = (before: string, after: string) => {
    const { from, to, insert } = changedSpan(before, after)
    expect(before.slice(0, from) + insert + before.slice(to)).toBe(after)
    return to - from + insert.length
  }
  expect(apply("one\ntwo\nthree", "one\nTWO\nthree")).toBe(6)
  expect(apply("aa", "aaa")).toBe(1)
  expect(apply("abab", "ab")).toBe(2)
  expect(apply("", "new")).toBe(3)
})

test("a renamed document keeps its tab", () => {
  const col = openUrl(openUrl(blankBrowser(), "https://a.test/"), docAddress("计划.md"))
  const tab = renameUrlTab(col, docAddress("计划.md"), docAddress("b.md")).tabs[1]
  expect(tab && browserTabLabel(browserUrl(tab))).toBe("b.md")
  expect(tab?.id).toBe("t2")
})
