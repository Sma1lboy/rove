import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { Rise } from "../src/transcript/markdown/markdown-body.tsx"
import { MarkdownRender } from "../src/transcript/markdown/markdown-render.tsx"
import { piecesOf } from "../src/transcript/markdown/pieces.ts"
import { MAX_TEX } from "../src/transcript/markdown/tex-syntax.ts"
import { texHtml } from "../src/transcript/markdown/tex.ts"

const html = (source: string) => renderToStaticMarkup(<MarkdownRender source={source} lines />)
const formulas = (source: string) =>
  [...html(source).matchAll(/data-tex="([^"]*)"/g)].map(([, tex]) => (tex as string).replaceAll("&amp;", "&"))

describe("formulas in chat Markdown", () => {
  test.each([
    [
      "\\[\n\\text{斜率}=\\frac{\\Delta y}{\\Delta w_2}\n=\\frac{a}{b}\n\\]",
      "\\text{斜率}=\\frac{\\Delta y}{\\Delta w_2}\n=\\frac{a}{b}",
    ],
    ["如下：\n\\[\n\\frac{0.06}{0.01}=\\boxed{6}\n\\]\n完", "\\frac{0.06}{0.01}=\\boxed{6}"],
    ["$$\nx_1^2\n$$", "x_1^2"],
    ["$$\na\n-b\n=\nc\n$$", "a\n-b\n=\nc"],
    ["> $$\n> x\n> + y\n> $$", "x\n+ y"],
    ["- 项\n\n  \\[\n  x\n  \\]", "x"],
    ["中文$x_1$中文", "x_1"],
    ["so \\(a+b\\) holds", "a+b"],
    ["inline $$E=mc^2$$ here", "E=mc^2"],
    ["| a |\n|---|\n| $n^2$ |", "n^2"],
    ["cost $\\$5 + x$ ok", "\\$5 + x"],
  ])("draws %j", (source, tex) => {
    expect(formulas(source)).toEqual([tex])
  })

  test.each([
    "$5 到 $10",
    "花了 $5，剩下 $",
    "from $5-$10 today",
    "echo $HOME and $PATH",
    "${a}-${b}",
    "\\$x$ is escaped",
    "`$x$` and `\\(y\\)`",
    "```\n$$\nx\n$$\n```",
    "    $$x$$",
    "[a](https://a.com/$x$) <https://a.com/\\(y\\)>",
    "see \\[1\\] and \\[TODO\\]",
    "a $x and `$y` b",
    "\\[\nnever closed",
    "$$\nbroken by\n\na blank line\n$$",
    "open \\( and \\( again",
    `$$\n${"x".repeat(MAX_TEX + 1)}\n$$`,
  ])("leaves %j alone", (source) => {
    expect(formulas(source)).toEqual([])
  })

  test("a long message keeps a formula in one piece", () => {
    const block = "\\[\n- a\n# b\n\\]\n"
    const source = `${"para\n\n".repeat(2000)}${block}\n${"para\n\n".repeat(2000)}`
    const pieces = piecesOf(source)?.flatMap((part) => part.pieces) ?? []
    expect(pieces.filter((piece) => piece.text.includes(block.trim()))).toHaveLength(1)
  })

  test("a formula cannot link, load or run away, and a broken one is left as typed", () => {
    const drawn = texHtml(
      "\\href{javascript:alert(1)}{x}\\includegraphics{https://a.com/a.png}\\htmlData{a=1}{y}",
      false,
    )
    expect(drawn).not.toMatch(/<a |<img|data-a=|href=/)
    expect(texHtml("\\def\\a{\\a\\a}\\a", false)).toBeNull()
    expect(texHtml("\\frac{1", true)).toBeNull()
  })
})

test("a formula still streaming in is never drawn half way", () => {
  const source = "\\[\n\\text{a}=\\frac{\\Delta y}{\\Delta w_2}\n\\]"
  for (let end = 1; end < source.length; end++)
    expect(
      renderToStaticMarkup(
        <Rise.Provider value>
          <MarkdownRender source={source.slice(0, end)} />
        </Rise.Provider>,
      ),
    ).not.toContain("data-tex")
})
