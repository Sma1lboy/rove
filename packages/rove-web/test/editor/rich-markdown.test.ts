import { describe, expect, spyOn, test } from "bun:test"
import { join } from "node:path"
import { Fragment, type Node as PmNode } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { meanings, parseAst } from "../../src/editor/rich/markdown/ast.ts"
import { MarkdownDocument } from "../../src/editor/rich/markdown/document.ts"
import { blockAst } from "../../src/editor/rich/markdown/to-ast.ts"
import { richSchema } from "../../src/editor/rich/schema.ts"
import { runApart } from "../fixtures/run-apart.ts"

const schema = richSchema()
const root = join(import.meta.dir, "../../../..")
const n = (name: string, attrs: Record<string, unknown> | null, content?: PmNode | PmNode[] | null): PmNode =>
  (schema.nodes[name] as NonNullable<(typeof schema.nodes)[string]>).create(attrs, content)
const words = (text: string, ...marks: string[]) =>
  schema.text(
    text,
    marks.map((one) => schema.mark(one)),
  )
const para = (...content: PmNode[]) => n("paragraph", null, content)

function open(text: string): { md: MarkdownDocument; doc: PmNode } {
  const md = new MarkdownDocument(schema)
  const result = md.open(text)
  if ("refused" in result) throw new Error(result.refused)
  return { md, doc: n("doc", null, result.nodes.length ? [...result.nodes] : [para()]) }
}

const kids = (doc: PmNode): PmNode[] => Array.from({ length: doc.childCount }, (_, i) => doc.child(i))
const means = (text: string) => JSON.stringify(meanings(parseAst(text).children, text))

function swapText(doc: PmNode, from: string, to: string): PmNode {
  let done = false
  const walk = (node: PmNode): PmNode => {
    if (!done && node.isText && node.text?.includes(from)) {
      done = true
      return schema.text(
        node.text.replace(from, () => to),
        node.marks,
      )
    }
    if (node.isLeaf) return node
    const next = kids(node).map(walk)
    return next.every((one, i) => one === node.child(i)) ? node : node.copy(Fragment.fromArray(next))
  }
  const out = walk(doc)
  if (!done) throw new Error(`no ${from}`)
  return out
}

const edit = (text: string, from: string, to: string): string => {
  const { md, doc } = open(text)
  return md.save(swapText(doc, from, to))
}

const files = (await runApart(["git", "ls-files", "*.md"], { cwd: root })).trim().split("\n")
const sources = await Promise.all(
  files.map(async (path) => ({
    path,
    text: await Bun.file(join(root, path))
      .text()
      .catch(() => ""),
  })),
)

describe("this repository's Markdown files", () => {
  test("opening and saving changes no byte", () => {
    expect(sources.length).toBeGreaterThan(300)
    const changed = sources.filter(({ text }) => {
      const { md, doc } = open(text)
      doc.check()
      return md.save(doc) !== text
    })
    expect(changed.map((one) => one.path)).toEqual([])
  }, 60_000)

  test("typing in one block leaves every other block as it was", () => {
    const wrong: string[] = []
    for (const { path, text } of sources) {
      const { md, doc } = open(text)
      const at = kids(doc).findIndex((node, i) => i >= doc.childCount / 2 && node.type.name === "paragraph")
      const target = doc.maybeChild(at)
      const raw = md.blocks(doc).find(({ node }) => node === target)?.raw
      if (!target?.lastChild?.isText || raw === undefined) continue
      const typed = target.copy(target.content.addToEnd(schema.text(" and more", target.lastChild.marks)))
      const saved = md.save(doc.copy(doc.content.replaceChild(at, typed)))
      const before = text.split("\n")
      const after = saved.split("\n")
      const lines = raw.split("\n").length
      let head = 0
      while (head < before.length && before[head] === after[head]) head++
      let tail = 0
      while (tail < before.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
      if (!saved.includes("and more") || before.length - head - tail > lines) wrong.push(path)
    }
    expect(wrong).toEqual([])
  }, 60_000)
})

test("a block of every kind written from scratch means the same as the original", async () => {
  const { doc } = open(await Bun.file(join(import.meta.dir, "../fixtures/blocks.md")).text())
  const blocks = kids(doc).filter((node) => node.type.name !== "sourceBlock")
  expect(blocks.length).toBeGreaterThan(30)
  const wrong = blocks.flatMap((node) => {
    const out = open("").md.save(n("doc", null, node))
    const want = JSON.stringify(meanings([blockAst({ origins: new WeakMap(), reuse: false }, node)], ""))
    return means(out) === want ? [] : [out]
  })
  expect(wrong).toEqual([])
})

describe("editing keeps the author's own way of writing", () => {
  const cases: [name: string, before: string, from: string, to: string, after: string][] = [
    ["star bullets", "* one\n* two\n\n\n\ntail\n", "two", "2", "* one\n* 2\n\n\n\ntail\n"],
    ["loose lists", "- one\n\n- two\n- three\n", "one", "1", "- 1\n\n- two\n- three\n"],
    ["indented lists", " - one\n - two\n", "one", "1", " - 1\n - two\n"],
    ["repeated numbers", "1. a\n1. b\n1. c\n", "b", "B", "1. a\n1. B\n1. c\n"],
    ["wide list padding", "-   one\n-   two\n", "two", "2", "-   one\n-   2\n"],
    ["underscore emphasis", "_one_ and __two__\n", "and", "or", "_one_ or __two__\n"],
    ["underlined headings", "Title\n=====\n\ntext\n", "Title", "Name", "Name\n====\n\ntext\n"],
    ["closed headings", "## Title ##\n", "Title", "Name", "## Name ##\n"],
    ["tilde fences", "~~~js\na\n~~~\n", "a", "b", "~~~js\nb\n~~~\n"],
    ["line breaks by spaces", "one  \ntwo\\\nthree\n", "two", "2", "one  \n2\\\nthree\n"],
    ["wrapped lines", "one\ntwo\nthree\n", "two", "2", "one\n2\nthree\n"],
    ["missing final newline", "one\n\ntwo", "two", "2", "one\n\n2"],
    ["Windows line endings", "one\r\n\r\ntwo\r\n", "two", "2", "one\r\n\r\n2\r\n"],
    [
      "bare and angle links",
      "see https://a.b/c and <https://d.e>.\n",
      "see",
      "read",
      "read https://a.b/c and <https://d.e>.\n",
    ],
    ["escaped dollars", "costs \\$5 now\n", "now", "then", "costs \\$5 then\n"],
    ["underscores in words", "the FOO_BAR_BAZ value\n", "value", "one", "the FOO_BAR_BAZ one\n"],
    ["heading straight above a list", "# A\n- one\n", "one", "1", "# A\n- 1\n"],
    [
      "aligned tables",
      "| a    | b   |\n|:-----|----:|\n| one  | two |\n| more | x   |\n",
      "one",
      "1",
      "| a    | b   |\n|:-----|----:|\n| 1    | two |\n| more | x   |\n",
    ],
    ["compact tables", "a|b\n-|-\n1|2\n3|4\n", "3", "5", "a|b\n-|-\n1|2\n| 5 | 4 |\n"],
    ["nested lists", "1. a\n   - b\n   - c\n2. d\n", "c", "C", "1. a\n   - b\n   - C\n2. d\n"],
    ["task lists", "- [x] a\n- [ ] b\n", "b", "B", "- [x] a\n- [ ] B\n"],
    ["quotes", "> one\n>\n> two\n", "two", "2", "> one\n>\n> 2\n"],
    ["Chinese bold", "**注意：**请看\n", "请看", "再看", "**注意：**再看\n"],
  ]
  for (const [name, before, from, to, after] of cases) test(name, () => expect(edit(before, from, to)).toBe(after))

  test("one item of a long list", () => {
    for (const mark of [(_: number) => " -  ", (i: number) => `${i + 3}. `]) {
      const lines = Array.from({ length: 200 }, (_, i) => `${mark(i)}item ${i}.${i % 7 ? "" : "\n"}`)
      const text = `${lines.join("\n")}\n\nafter\n`
      expect(edit(text, "item 100.", "changed")).toBe(text.replace("item 100.", "changed"))
      expect(edit(text, "item 0.", "changed")).toBe(text.replace("item 0.", "changed"))
      expect(edit(text, "item 199.", "changed")).toBe(text.replace("item 199.", "changed"))
    }
  })

  test("adding and removing items of a long list", () => {
    const line = (i: number | string) => `* item ${i}\n`
    const text = Array.from({ length: 100 }, (_, i) => line(i)).join("")
    const { md, doc } = open(text)
    const items = kids(doc.child(0))
    const save = (next: PmNode[]) => md.save(n("doc", null, n("bulletList", null, next)))
    expect(save(items.filter((_, i) => i !== 50))).toBe(text.replace(line(50), ""))
    const added = n("listItem", null, para(words("item new")))
    expect(save([...items.slice(0, 50), added, ...items.slice(50)])).toBe(
      text.replace(line(50), line("new") + line(50)),
    )
    expect(save([...items, added])).toBe(text + line("new"))
    expect(save([added, ...items])).toBe(line("new") + text)
  })

  test("undoing an edit gives the original bytes back", () => {
    const text = "* one\n\n\n+ two\n\n[a]: b\n"
    const { md, doc } = open(text)
    const changed = swapText(doc, "two", "three")
    expect(md.save(changed)).not.toBe(text)
    expect(md.save(swapText(changed, "three", "two"))).toBe(text)
  })

  test("removing and adding blocks keeps the neighbours", () => {
    const { md, doc } = open("one\n\n\ntwo\n\n* a\n* b\n\nlast")
    const [a, b, c, d] = kids(doc) as [PmNode, PmNode, PmNode, PmNode]
    expect(md.save(n("doc", null, [a, c, d]))).toBe("one\n\n* a\n* b\n\nlast")
    expect(md.save(n("doc", null, [a, para(words("new")), b, c, d]))).toBe("one\n\nnew\n\ntwo\n\n* a\n* b\n\nlast")
    expect(md.save(n("doc", null, [a, b, c, d, para(words("end"))]))).toBe("one\n\n\ntwo\n\n* a\n* b\n\nlast\n\nend")
  })
})

describe("what the editor has no form for stays as source", () => {
  const cases: [kind: string, text: string][] = [
    ["frontmatter", "---\ntitle: x\nlist: [a]\n---\n"],
    ["html", "<details>\n<summary>x</summary>\n\n"],
    ["comment", "<!-- note\nmore -->\n"],
    ["definition", "[a]: https://a.b 'T'\n[b]: https://c.d\n"],
    ["footnote", "[^1]: words\n    more\n"],
    ["table", "| a |\n| - |\n| b | lost |\n"],
  ]
  for (const [kind, text] of cases)
    test(kind, () => {
      const { md, doc } = open(`${text}\nafter\n`)
      expect(doc.child(0).type.name).toBe("sourceBlock")
      expect(doc.child(0).attrs.kind).toBe(kind)
      expect(md.save(swapText(doc, "after", "later"))).toBe(`${text}\nlater\n`)
    })

  test("reference links and inline HTML stay while the words around them change", () => {
    const text = "See [the guide][g] and H<sub>2</sub>O[^1] now.\n\n[g]: https://a.b\n\n[^1]: Note\n"
    expect(edit(text, "now", "then")).toBe(text.replace("now", "then"))
  })

  test("a file that mixes line endings is not opened", () => {
    expect(new MarkdownDocument(schema).open("a\r\nb\nc\r\n")).toEqual({ refused: "lineEndings" })
  })
})

describe("typed text never turns into markup", () => {
  test("text that looks like Markdown", () => {
    const lines = [
      "1. a",
      "# h",
      "- a",
      "+ a",
      "* a",
      "---",
      "***",
      "> q",
      "```",
      "~~~",
      "| a | b |",
      "=",
      "==",
      "[a](b)",
      "[a]: b",
      "![a](b)",
      "*a*",
      "_a_",
      "~~a~~",
      "`a`",
      "<b>a</b>",
      "<!-- a -->",
      "&amp;",
      "&#35;",
      "\\",
      "\\*",
      "a\\",
      "[ ]",
      "[x]",
      "[x] a",
      "    code",
      "1) a",
      "[^1]",
      "[^1]: a",
      "http://a.b_c_",
      "a@b.co",
      "<https://a.b>",
      "**a** b",
      "中文**重点**后",
      "*",
      "**",
      "***a",
      "`",
      "``a",
    ]
    for (const line of lines) {
      const doc = n("doc", null, [para(words("before")), para(words(line)), para(words("after"))])
      const back = open(open("").md.save(doc)).doc
      expect([line, kids(back).map((node) => node.type.name)]).toEqual([line, ["paragraph", "paragraph", "paragraph"]])
      expect([line, back.child(1).textContent]).toEqual([line, line.trim()])
    }
  })

  test("random documents read back the same", () => {
    let seed = 7
    const pick = (max: number) => {
      seed = (seed + 0x6d2b79f5) | 0
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
      return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * max)
    }
    const from = <T>(list: readonly T[]): T => list[pick(list.length)] as T
    const bits = [
      "a",
      "b c",
      " ",
      "*",
      "_",
      "`",
      "~",
      "[",
      "]",
      "(",
      ")",
      "!",
      "#",
      "-",
      "+",
      ">",
      "|",
      "\\",
      "<",
      "&",
      "1.",
      "中",
      "。",
      "：",
      "é",
      "$",
      ":",
      "https://a.b",
      '"',
      "=",
      "x_y",
      "😀",
    ]
    const inline = (cell: boolean): PmNode[] =>
      Array.from({ length: 1 + pick(5) }, () => {
        const kind = pick(12)
        const marks = ["bold", "italic", "strike"].filter(() => pick(4) === 0).map((one) => schema.mark(one))
        if (kind === 0 && !cell) return n("softBreak", null)
        if (kind === 1) return n("hardBreak", null)
        if (kind === 2) return n("picture", { src: "a b.png", alt: from(bits) })
        const text = Array.from({ length: 1 + pick(4) }, () => from(bits)).join("")
        if (kind === 3) return schema.text(text, [schema.mark("code"), ...marks])
        if (kind === 4)
          return schema.text(text, [
            schema.mark("link", { href: from(["https://a.b/c_d", "x.md", "a b(c.md"]) }),
            ...marks,
          ])
        return schema.text(text, marks)
      })
    const block = (depth: number): PmNode => {
      const kind = pick(depth > 2 ? 4 : 9)
      if (kind === 0) return n("heading", { level: 1 + pick(6) }, inline(true))
      if (kind === 1)
        return n("codeBlock", { language: from([null, "js"]) }, words(from(["a", "```\nx", "  a\n\n~~~~", "\n"])))
      if (kind === 2) return n("horizontalRule", null)
      if (kind === 3 || kind === 4) return para(...inline(false))
      if (kind === 5) return n("blockquote", null, [block(depth + 1), block(depth + 1)])
      if (kind === 6 || kind === 7) {
        const checked = pick(3) === 0
        const items = Array.from({ length: 1 + pick(3) }, () =>
          n("listItem", { checked: checked ? pick(2) === 0 : null }, [
            para(...inline(false)),
            ...(pick(3) ? [] : [block(depth + 1)]),
          ]),
        )
        return kind === 6 ? n("bulletList", null, items) : n("orderedList", { start: 1 + pick(12) }, items)
      }
      const columns = 1 + pick(3)
      const align = Array.from({ length: columns }, () => from([null, "left", "right", "center"]))
      const row = (cell: string) =>
        n(
          "tableRow",
          null,
          align.map((one) => n(cell, { align: one }, para(...inline(true)))),
        )
      return n("table", null, [row("tableHeader"), ...Array.from({ length: pick(3) }, () => row("tableCell"))])
    }
    const wrong: string[] = []
    for (let i = 0; i < 500; i++) {
      const doc = n(
        "doc",
        null,
        Array.from({ length: 1 + pick(4) }, () => block(0)),
      )
      const out = open("").md.save(doc)
      const want = JSON.stringify(
        meanings(
          kids(doc).map((node) => blockAst({ origins: new WeakMap(), reuse: false }, node)),
          "",
        ),
      )
      if (means(out) !== want) wrong.push(`${out}\nWANT ${want}\nGOT  ${means(out)}`)
      if (means(out) !== want) continue
      const again = open(out)
      if (again.md.save(again.doc) !== out) wrong.push(`unstable\n${out}`)
      const letters = (one: PmNode) => one.textContent.replace(/\s+/g, "")
      if (letters(again.doc) !== letters(doc)) wrong.push(`letters\n${out}\n${letters(doc)}\n${letters(again.doc)}`)
    }
    expect([
      wrong.length,
      wrong
        .sort((a, b) => a.length - b.length)
        .slice(0, 6)
        .join("\n\n"),
    ]).toEqual([0, ""])
  }, 120_000)
})

describe("a quote names the lines it came from", () => {
  const text =
    "---\na: 1\n---\n\nPlan\n====\n\n* one\n* two\n  - deep\n    more\n* three\n\n\n| a |\n| - |\n| b |\n| c |\n\nlast\nline\n"
  const at = (doc: PmNode, word: string): number => {
    let found = -1
    doc.descendants((node, pos) => {
      if (node.isText && found < 0 && node.text?.includes(word)) found = pos + (node.text.indexOf(word) ?? 0)
    })
    return found
  }
  const cases: [from: string, to: string, lines: [number, number]][] = [
    ["Plan", "Plan", [5, 6]],
    ["one", "one", [8, 8]],
    ["one", "two", [8, 9]],
    ["deep", "more", [10, 11]],
    ["three", "three", [12, 12]],
    ["b", "c", [17, 18]],
    ["last", "line", [20, 21]],
    ["two", "last", [9, 20]],
  ]
  for (const [from, to, [first, last]] of cases)
    test(`${from} to ${to}`, () => {
      const { md, doc } = open(text)
      const selection = TextSelection.create(doc, at(doc, from), at(doc, to) + to.length)
      expect(md.passage(doc, selection)).toMatchObject({ from: first, to: last })
    })
  test("a selection that stops at the start of the next item leaves that item out", () => {
    const { md, doc } = open(text)
    expect(md.passage(doc, TextSelection.create(doc, at(doc, "one"), at(doc, "two")))).toEqual({ from: 8, to: 8 })
  })
  const rows = "Soft one\nsoft two\nsoft three\n\n```sh\nnpm test\nbuild\nnpm check\n```\n\n<div>\nraw words\n</div>\n"
  for (const [word, line] of [
    ["soft two", 2],
    ["soft three", 3],
    ["npm test", 6],
    ["npm check", 8],
    ["raw words", 12],
  ] as const)
    test(`only the line of "${word}" is named inside its block`, () => {
      const { md, doc } = open(rows)
      const from = at(doc, word)
      expect(md.passage(doc, TextSelection.create(doc, from, from + word.length))).toEqual({ from: line, to: line })
    })
  test("whole blocks are quoted as the file has them", () => {
    const { md, doc } = open(text)
    const selection = TextSelection.create(doc, at(doc, "Plan"), at(doc, "two") + 3)
    expect(md.passage(doc, selection)).toEqual({ from: 5, to: 9, source: "Plan\n====\n\n* one\n* two" })
  })
  test("a pick in a very long list does not read the whole list", () => {
    const { md, doc } = open("- A task with **bold** and `code` in one line.\n".repeat(9000))
    const list = doc.child(0)
    const from = 1 + list.content.size - list.child(8999).nodeSize + 2
    const read = spyOn(String.prototype, "charCodeAt")
    const passage = md.passage(doc, TextSelection.create(doc, from, from + 6))
    const chars = read.mock.calls.length
    read.mockRestore()
    expect(passage).toEqual({ from: 9000, to: 9000 })
    expect(chars).toBeGreaterThan(0)
    expect(chars).toBeLessThan(5000)
  })
})
