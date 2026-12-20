import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { MarkdownView } from "../src/transcript/markdown-view.tsx"
import { linkTarget } from "../src/transcript/markdown/markdown-render.tsx"

const html = (source: string, props: { needle?: string; rise?: boolean } = {}) =>
  renderToStaticMarkup(<MarkdownView source={source} {...props} />)
const body = (source: string) =>
  html(source)
    .replace(/ class="[^"]*"/g, "")
    .replace(/^<div>|<\/div>$/g, "")

describe("what an agent writes renders as Markdown", () => {
  test.each([
    ["url with parens", "[w](https://en.wikipedia.org/wiki/A_(b))", '<a href="https://en.wikipedia.org/wiki/A_(b)"'],
    ["link title", '[w](https://a.com "t")', '<a href="https://a.com"'],
    ["mailto", "[m](mailto:a@b.c)", '<a href="mailto:a@b.c"'],
    ["strike", "~~old~~", "<p><del>old</del></p>"],
    ["single tilde is text", "约~100 到~200", "<p>约~100 到~200</p>"],
    ["escape", "\\*not em\\*", "<p>*not em*</p>"],
    ["bold with ** in code", "**use `a**b` now**", "<p><strong>use <code>a**b</code> now</strong></p>"],
    ["bold+em", "***both***", "<p><em><strong>both</strong></em></p>"],
    ["wrapped item", "- first line\n  continues here\n- second", "<li>first line\ncontinues here</li>"],
    ["code in item", "1. step\n   ```sh\n   ls\n   ```\n2. next", "<code>ls</code>"],
    ["bullets under number", "1. one\n   - sub\n2. two", "<li>one<ul><li>sub</li></ul></li>"],
    ["list in quote", "> - a\n> - b", "<blockquote><ul><li>a</li><li>b</li></ul></blockquote>"],
    ["loose list", "1. one\n\n2. two", "<li><p>one</p></li>"],
    [
      "table no outer pipes",
      "a | b\n--- | ---\n1 | 2",
      "<th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td>",
    ],
    ["pipe in cell code", "| a | b |\n|---|---|\n| `x\\|y` | 2 |", "<td><code>x|y</code></td>"],
    ["double backtick", "``a`b``", "<p><code>a`b</code></p>"],
    ["snake_case stays a word", "snake_case_name", "<p>snake_case_name</p>"],
    ["ordered list keeps counting", "3. three\n4. four", '<ol start="3">'],
    ["heading levels step down", "# a\n### b", "<h3>a</h3><h4>b</h4>"],
  ])("%s", (_, source, expected) => {
    expect(body(source)).toContain(expected)
  })

  test("an image shows as a link to it; nothing is fetched", () => {
    const out = body("![shot](https://a.com/x.png)")
    expect(out).toContain('<a href="https://a.com/x.png" target="_blank" rel="noopener noreferrer">shot</a>')
    expect(out).not.toContain("<img")
  })

  test("raw HTML is text, and only http(s), mailto, rove:// and local paths link", () => {
    expect(body("<b>raw</b> <script>x</script>")).toContain("&lt;b&gt;raw&lt;/b&gt;")
    expect(body("<b>raw</b>")).not.toContain("<b>")
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "docs/a.md", "//evil.example/a"]) {
      const out = body(`[x](${bad})`)
      expect(out).toBe("<p>x</p>")
    }
  })

  test("a localhost address opens in the Browser panel; a footnote label stays for screen readers", () => {
    expect(html("[app](http://localhost:5173/x)")).toContain('data-local-browser="true"')
    expect(html("[site](https://a.dev)")).not.toContain("data-local-browser")
    expect(html("a[^1]\n\n[^1]: note")).toContain("sr-only")
  })

  test("Chinese bold closes after full-width punctuation", () => {
    expect(body("这是**重点。**后面继续")).toBe("<p>这是<strong>重点。</strong>后面继续</p>")
    expect(body("**原因（推断）**：底色")).toBe("<p><strong>原因（推断）</strong>：底色</p>")
    expect(body("**“老这样”**说明经常")).toBe("<p><strong>“老这样”</strong>说明经常</p>")
    expect(body("用**`a.ts`**文件")).toBe("<p>用<strong><code>a.ts</code></strong>文件</p>")
    expect(body("**未完成的加粗")).toBe("<p>**未完成的加粗</p>")
  })

  test("a bare address stops before Chinese text, and drops a sentence's closing dot", () => {
    expect(body("看https://a.com/x，然后")).toContain(
      '看<a href="https://a.com/x" target="_blank" rel="noopener noreferrer">https://a.com/x</a>，然后</p>',
    )
    expect(body("see https://b.dev/q.")).toContain(">https://b.dev/q</a>.</p>")
  })

  test("task items show a box, in any list marker and depth", () => {
    const out = html("- [x] a\n  * [ ] b\n- [link](https://x.io)\n\n1. [X] c")
    expect(out.match(/list-none/g)?.length).toBe(3)
    expect(out).not.toContain("<input")
  })

  test("an unclosed fence runs to the end, and a fence's own Markdown is left alone", () => {
    const out = body("```\n# not a heading\n**not bold**")
    expect(out).toContain("<code># not a heading\n**not bold**</code>")
    expect(out).not.toContain("<h")
  })

  test("search marks hits in prose and code; rising text splits into words", () => {
    expect(html("find **me** and `me`", { needle: "me" }).match(/data-hit/g)?.length).toBe(2)
    expect(html("one two", { rise: true }).match(/animate-char-in/g)?.length).toBe(2)
  })
})

test("a local path links as a file; a line number is dropped; angle brackets allow spaces", () => {
  const file = (path: string) => `rove://file/${encodeURIComponent(path)}`
  expect(linkTarget("/Users/me/Codex/report.md")).toBe(file("/Users/me/Codex/report.md"))
  expect(linkTarget("/r/src/a.ts:12")).toBe(file("/r/src/a.ts"))
  expect(linkTarget("/r/src/a.ts:12:4")).toBe(file("/r/src/a.ts"))
  expect(linkTarget("/r/src/a.ts#L12-L20")).toBe(file("/r/src/a.ts"))
  expect(body("[n](</Users/me/my file.md>)")).toBe("<p>n</p>")
  expect(html("[n](</Users/me/my file.md>)")).not.toContain("/Users")
})
