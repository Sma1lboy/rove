import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { ImagesContext, MarkdownView } from "../src/transcript/markdown-view.tsx"
import { linkTarget } from "../src/transcript/markdown/markdown-render.tsx"
import { titleOf } from "../src/transcript/mermaid/mermaid-block.tsx"

const html = (source: string, props: { needle?: string; rise?: boolean; cards?: boolean } = {}) =>
  renderToStaticMarkup(<MarkdownView source={source} {...props} />)
const body = (source: string, props: { rise?: boolean; cards?: boolean } = {}) =>
  html(source, props)
    .replace(/ class="[^"]*"/g, "")
    .replace(/^<div><div>|<\/div><\/div>$/g, "")
const streamed = (source: string) =>
  body(source, { rise: true }).replace(/<span(?: data-rise="")?>([^<]*)<\/span>/g, "$1")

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
    ["heading levels step down", "# a\n### b", '<h3 data-level="1">a</h3><h4 data-level="3">b</h4>'],
  ])("%s", (_, source, expected) => {
    expect(body(source)).toContain(expected)
  })

  test("a web image is a placeholder naming its site until clicked; a bare image URL stays a link", () => {
    const out = body("![shot](https://a.com/x.png)")
    expect(out).toContain('data-image-state="external"')
    expect(out).toContain("Image from a.com")
    expect(out).not.toContain("<img")
    expect(out).not.toContain("<link")
    expect(body("see https://a.com/x.png")).toContain('<a href="https://a.com/x.png"')
    expect(body("[pic](https://a.com/x.png)")).toContain('<a href="https://a.com/x.png"')
  })

  test("a local image, written as an image or a link to the file, goes to the chat's image renderer", () => {
    const asked: string[] = []
    const image = (href: string) => {
      asked.push(href)
      return <i>img</i>
    }
    const out = (source: string) =>
      renderToStaticMarkup(
        <ImagesContext.Provider value={image}>
          <MarkdownView source={source} />
        </ImagesContext.Provider>,
      )
    expect(out("![a](/w/shot.png)")).toContain("<i>img</i>")
    expect(out("[a](/w/shot.svg)")).toContain("<i>img</i>")
    expect(out("[a](/w/notes.md)")).not.toContain("<i>img</i>")
    expect(asked).toEqual(["rove://file/%2Fw%2Fshot.png", "rove://file/%2Fw%2Fshot.svg"])
  })

  test("a local image nobody can read stays the file link it was; an image still being written shows nothing", () => {
    expect(body("![a](/w/shot.png)")).toBe("<p>a</p>")
    expect(streamed("看 ![图](/w/sh")).toBe("<p>看 </p>")
    expect(streamed("看 ![图](https://a.com/x.pn")).not.toContain("a.com")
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
    expect(body("看https://a.com/x然后")).toContain(">https://a.com/x</a>然后</p>")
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
    expect(html("one two", { rise: true }).match(/animate-stream-fade/g)?.length).toBe(2)
  })
})

test("a local path links as a file; a line number is dropped; angle brackets allow spaces", () => {
  const file = (path: string) => `rove://file/${encodeURIComponent(path)}`
  expect(linkTarget("/Users/me/Codex/report.md")).toBe(file("/Users/me/Codex/report.md"))
  expect(linkTarget("/r/src/a.ts:12")).toBe(file("/r/src/a.ts:12"))
  expect(linkTarget("/r/src/a.ts:12:4")).toBe(file("/r/src/a.ts:12:4"))
  expect(linkTarget("/r/src/a.ts#L12-L20")).toBe(file("/r/src/a.ts#L12-L20"))
  expect(body("[n](</Users/me/my file.md>)")).toBe("<p>n</p>")
  expect(html("[n](</Users/me/my file.md>)")).not.toContain("/Users")
})

describe("a reply still being written", () => {
  test("unfinished bold, code and links close while streaming; a finished reply keeps its stars", () => {
    expect(streamed("**没写完的加粗")).toBe("<p><strong>没写完的加粗</strong></p>")
    expect(streamed("看 `没写完的代码")).toBe("<p>看 <code>没写完的代码</code></p>")
    expect(streamed("[没写完的链接](https://a.com/lo")).toBe("<p>没写完的链接</p>")
    expect(body("**没写完的加粗")).toBe("<p>**没写完的加粗</p>")
    expect(body("a *b")).toBe("<p>a *b</p>")
  })

  test("a table shows from its first row while streaming", () => {
    expect(streamed("| a | b |\n|---|---|\n| 1 |")).toContain("<td>1</td><td></td>")
  })

  test("an unfinished card stays open, and completion never writes into its fence", () => {
    const card = (source: string) => html(source, { rise: true, cards: true })
    expect(card('intro\n\n```rove-chart\n{"a":1 **b')).toContain("data-card-live")
    expect(body('intro\n\n```rove-chart\n{"a":1 **b', { rise: true })).toContain("{&quot;a&quot;:1 **b</code>")
    expect(card("```rove-ch")).not.toContain("<pre")
  })
})

test("a diagram that is still being written stays source, and never says it is broken", () => {
  const reply = "See:\n\n```mermaid\nflowchart LR\n  a --> b\n```\n\nDone."
  for (let end = reply.indexOf("flowchart") + 1; end <= reply.indexOf("```\n\nDone"); end++) {
    const out = html(reply.slice(0, end), { rise: true })
    expect(out).toContain('data-md-diagram="source"')
    expect(out).toContain("flowchart LR".slice(0, end - reply.indexOf("flowchart")).trimEnd())
  }
  expect(html(reply)).toContain('data-md-diagram="source"')
  expect(html(reply.replace("mermaid", "ts"))).not.toContain("data-md-diagram")
})

test("a diagram's name comes from its own title", () => {
  expect(titleOf('pie title Lines changed\n "web" : 61')).toBe("Lines changed")
  expect(titleOf('---\ntitle: "How it goes"\n---\nflowchart LR\n a-->b')).toBe("How it goes")
  expect(titleOf("flowchart LR\n accTitle: 登录\n a-->b")).toBe("登录")
  for (const line of ["title --> b", "titleCheck --> b", "title1[Title] --> b"])
    expect(titleOf(`flowchart LR\n ${line}`)).toBeNull()
})
