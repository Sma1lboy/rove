import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { parseAst } from "../src/editor/rich/markdown/ast.ts"
import { LongParse } from "../src/editor/rich/markdown/parse-long.ts"
import { Pieces } from "../src/transcript/markdown/markdown-body.tsx"
import { MarkdownRender } from "../src/transcript/markdown/markdown-render.tsx"
import { type Part, piecesOf } from "../src/transcript/markdown/pieces.ts"
import { stepsOf } from "./cost/regex-steps.ts"

const whole = (source: string) => renderToStaticMarkup(<MarkdownRender source={source} lines />)
const drawn = (source: string, parts: readonly Part[]) =>
  renderToStaticMarkup(
    <Pieces.Provider value={{ parts, drawn: null }}>
      <MarkdownRender source={source} lines />
    </Pieces.Provider>,
  )

const pieced = (source: string, parts: readonly Part[]) =>
  drawn(source, parts)
    .replace(
      /<div role="presentation" class="contents" data-piece="">((?:<li[ >]).*?<\/li>)<\/div>(?=<div role="presentation"|<\/[uo]l>)/gs,
      "$1",
    )
    .replaceAll("</tbody><tbody>", "")

const count = (parts: readonly Part[]) => parts.reduce((sum, { pieces }) => sum + pieces.length, 0)

function same(source: string, name: string, least?: number): number {
  const parts = piecesOf(source, least)
  if (!parts) return 0
  const [a, b] = [whole(source), pieced(source, parts)]
  if (a !== b) {
    let at = 0
    while (a[at] === b[at]) at++
    expect({ name, html: b.slice(Math.max(0, at - 200), at + 300) }).toEqual({
      name,
      html: a.slice(Math.max(0, at - 200), at + 300),
    })
  }
  const read = new LongParse(source, parts)
  while (!read.done) read.step()
  expect({ name, blocks: read.finish().children }).toEqual({ name, blocks: parseAst(source).children })
  return count(parts)
}

const many = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i)).join("")

const LONG = {
  "tight bullets": many(900, (i) => `- row ${i} with **bold** and \`code\`\n`),
  "tight numbers": `Intro:\n${many(900, (i) => `${i + 1}. row ${i} with **bold**\n`)}\nafter\n`,
  "numbers from seven": `## Steps\n${many(900, (i) => `${i + 7}) row ${i} with **bold**\n`)}`,
  "bullets a blank line apart": many(900, (i) => `* row ${i} with **bold**\n\n`),
  "bullets now and then a blank line apart": many(900, (i) => `* row ${i} with **bold**\n${i % 40 ? "" : "\n"}`),
  "bullets with a blank line only inside": many(400, (i) => `- row ${i}\n\n  more of ${i}\n`),
  "tasks with nested items": many(500, (i) => `- [${i % 2 ? "x" : " "}] row ${i}\n  - under ${i}\n    1. deeper\n`),
  "code in items": many(300, (i) => `- row ${i}\n  \`\`\`sh\n  ls ${i}\n  \`\`\`\n`),
  "a table": `| a | b |\n|:--|--:|\n${many(900, (i) => `| row ${i} | \`x\\|y\` |\n`)}\nafter\n`,
  "code with blank lines and headings": `\`\`\`md\n${many(500, (i) => `# not a heading ${i}\n\n- nor a list\n\n`)}\`\`\`\n\n# end\n`,
  "code never closed": `# a\n\n~~~\n${many(500, (i) => `line ${i}\n\n`)}`,
  "links defined at the end": `${many(400, (i) => `See [the plan][plan] and [row ${i}].\n\n`)}[plan]: https://a.com/plan "Plan"\n[row 3]: https://a.com/3\n`,
  "a comment over blank lines": `${many(200, (i) => `text ${i}\n\n`)}<!-- one\n\n# two\n\nthree -->\n\n${many(300, (i) => `text ${i}\n\n`)}`,
  "words that open with a tag, right above code": many(
    300,
    (i) => `<b>Step ${i}</b>: run\n\`\`\`\nls ${i}\n\n# not a heading\n\`\`\`\n\n`,
  ),
  "an item that goes on with a number sign": many(900, (i) => `- row ${i}, see issue\n#${i} for more\n`),
  "links used and defined by the hundred": `${many(400, (i) => `See [Row  ${i}] and [this][row ${i + 1}].\n\n`)}${many(400, (i) => `[row ${i}]: https://a.com/${i}\n`)}`,
  "windows line ends": many(900, (i) => `- row ${i}\r\n`),
}

test("a byte order mark inside a long text does not shift what comes after it", () => {
  const source = many(900, (i) => `${i % 7 ? "" : "\uFEFF"}Paragraph ${i} with **bold** words.\n\n`)
  const parts = piecesOf(source)
  expect(parts).not.toBeNull()
  expect(new LongParse(source, parts).finish()).toEqual(parseAst(source))
})

const BITS = [
  "[C] [a b][A]",
  "- a\n<b>x</b> lazy\n- b",
  "- a\n#12 lazy\n- b",
  "#12 is no heading",
  "<https://a.com>",
  "words\n<br>\nmore",
  '<span class="a">',
  "<b>Bold</b>: words",
  "# Heading",
  "### Deep `code`",
  "Title\n---",
  "Title\n===",
  "plain words here\nover two lines",
  "words  \nbroken line",
  "- a\n- b\n- c",
  "- a\n\n- b",
  "* one\n  * two\n    * three",
  "+ x\n\n  inside\n+ y",
  "1. a\n2. b",
  "3) c\n4) d",
  "1. a\n\n   ```\n   code\n\n   more\n   ```\n2. b",
  "- a\nlazy line\n- b",
  "- a\n - b\n  - c",
  "-\n- b",
  "- \n\n  x",
  "-     code in item\n- b",
  "-\ttab\n- b",
  "10. ten\n    in it\n\n  not in it",
  "> quote\n> more",
  "> - a\n> - b\n\n> next",
  "> lazy\nstill quote",
  "> ```\n> open\n",
  "```js\nconst a = 1\n\n# no\n```",
  "~~~\n- no\n~~~",
  "````\n```\n\n````",
  "    indented\n\n    code",
  "| a | b |\n|---|---|\n| 1 | 2 |",
  "a | b\n--- | ---\n1 | 2",
  "| a |\n|---|\n| 1 |\nlazy row",
  "---",
  "* * *",
  "- - -",
  "- # head\n- b",
  "- a\n# b\n- c",
  "- a\n```\n\nx\n```",
  "<div>\n# in html\n\nafter\n</div>",
  "<!-- c -->",
  "<!-- c\n\n- d -->",
  "<pre>\n\n- x\n\n</pre>",
  "text <b>bold</b>",
  "<details>\n<summary>s</summary>\n\nwords\n</details>",
  "[a] and [b][c]",
  "[c]: /url",
  "[a]: <x y> 'title'",
  '[d]: /u\n"title"',
  "[c]: /other",
  "- [e]: /in-list",
  "![i](x.png)",
  "https://a.com，中文",
  "**中文**后",
  "\\- no list",
  "1986. A year\n- b",
  "2. two\nwords\n2. no list",
  "a\n1. b\n2. c",
  "a\n- b",
  "*\n\n* b",
  "- ```\n  b\n  ```\n- c",
  "- <!-- x -->\n- y",
  "&nbsp;",
  "\u00a0",
  "\t- code",
  " - one in\n - two in",
  "   1. three in",
  "- a\n\n\n- b\n\n\n\nc",
]

function random(seed: number) {
  let at = seed
  return (n: number) => {
    at = (at * 1103515245 + 12345) & 0x7fffffff
    return (at >> 8) % n
  }
}

describe("a document drawn or read in pieces is the document drawn or read whole", () => {
  test.each(Object.entries(LONG))("%s", (name, source) => {
    const pieces = same(source, name)
    const uncut = [
      "bullets with a blank line only inside",
      "code with blank lines and headings",
      "code never closed",
      "an item that goes on with a number sign",
    ]
    if (!uncut.includes(name)) expect(pieces).toBeGreaterThan(1)
  })

  test("a list with one blank line near its end is cut as fast as any other", () => {
    const steps = (rows: number) => stepsOf(() => expect(piecesOf(`${"- a\n".repeat(rows)}\n- b\n`)).not.toBeNull())
    expect(steps(8000) / steps(2000)).toBeLessThan(5)
  })

  test("anything put after anything", () => {
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 400); seed++) {
      const next = random(seed)
      let source = ""
      for (let i = 0; i < 6; i++) source += BITS[next(BITS.length)] + (next(3) ? "\n\n" : "\n")
      same(source, source, 1)
    }
  }, 30_000)
})
