import { TextFileError } from "../../text-file.ts"

export interface DocPage {
  readonly title: string
  readonly html: string
  readonly missing: readonly string[]
}

interface MarkdownToHtml {
  html(text: string, options: Record<string, unknown>): string
  render(text: string, on: { heading(text: string, about: { level: number }): string }): string
}

const MARKDOWN = { noHtmlBlocks: true, noHtmlSpans: true, autolinks: true, headings: { ids: true } }
const LINKS = /^(?:https?:|mailto:|#)/i
const IMAGES = /^(?:https?:|data:image\/)/i

const STYLE = `
:root{color-scheme:light dark;--ink:#1f2328;--dim:#59636e;--line:#d1d9e0;--fill:#f6f8fa;--link:#0969da}
@media(prefers-color-scheme:dark){:root{--ink:#e6edf3;--dim:#9198a1;--line:#3d444d;--fill:#161b22;--link:#4493f8}}
body{margin:0;color:var(--ink);background:Canvas;font:16px/1.65 system-ui,sans-serif}
main{max-width:46rem;margin:0 auto;padding:2.5rem 1.25rem 5rem;overflow-wrap:break-word}
h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.8em 0 .6em}
h1{font-size:1.75rem}h2{font-size:1.35rem}h3{font-size:1.1rem}h4,h5,h6{font-size:1rem}
main>:first-child{margin-top:0}
p,ul,ol,pre,table,blockquote{margin:0 0 1em}
ul,ol{padding-left:1.5em}
a{color:var(--link)}
img{max-width:100%;height:auto}
code{font:.875em/1.5 ui-monospace,monospace;background:var(--fill);padding:.15em .35em;border-radius:4px}
pre{background:var(--fill);padding:.9em 1em;border-radius:6px;overflow-x:auto}
pre code{background:none;padding:0}
blockquote{margin-left:0;padding-left:1em;border-left:3px solid var(--line);color:var(--dim)}
table{display:block;overflow-x:auto;border-collapse:collapse}
th,td{padding:.4em .75em;border:1px solid var(--line);text-align:left}
hr{border:0;border-top:1px solid var(--line);margin:2em 0}
.task-list-item{list-style:none}.task-list-item input{margin:0 .5em 0 -1.4em}
`

const escaped = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)

function docTitle(markdown: MarkdownToHtml, name: string, text: string): string {
  const found: string[] = []
  markdown.render(text.replace(/^\uFEFF/, ""), {
    heading(said, { level }) {
      if (level === 1) found.push(said.replace(/\s+/g, " ").trim())
      return ""
    },
  })
  return found.find(Boolean) ?? name.replace(/\.md$/i, "")
}

export function docPage(name: string, text: string): DocPage {
  const bun = (globalThis as { Bun?: { markdown?: MarkdownToHtml } }).Bun
  if (!bun?.markdown) throw new TextFileError("DOC_NO_RENDERER", "sharing a document needs Bun 1.3.11 or newer")
  const title = docTitle(bun.markdown, name, text)
  const missing: string[] = []
  const body = new HTMLRewriter()
    .on("a", {
      element(el) {
        el.removeAttribute("title")
        if (!LINKS.test(el.getAttribute("href") ?? "")) el.removeAttribute("href")
      },
    })
    .on("img", {
      element(el) {
        el.removeAttribute("title")
        const src = el.getAttribute("src") ?? ""
        if (IMAGES.test(src)) return
        missing.push(src)
        el.replace((el.getAttribute("alt") ?? "").replace(/</g, "&lt;"), { html: true })
      },
    })
    .transform(bun.markdown.html(text.replace(/^\uFEFF/, ""), MARKDOWN))
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escaped(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}</main>
</body>
</html>
`
  return { title, html, missing }
}
