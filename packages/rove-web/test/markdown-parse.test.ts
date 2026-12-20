import { describe, expect, test } from "bun:test"
import { parseInline, parseMarkdown } from "../src/transcript/markdown-parse.ts"

describe("parseMarkdown", () => {
  test("a numbered list keeps counting after bullets nested under one of its items", () => {
    const blocks = parseMarkdown("1. one\n   - a\n   - b\n2. two\n3. three")
    expect(blocks.map((b) => b.t === "list" && [b.ordered, b.start, b.items.length])).toEqual([
      [true, undefined, 1],
      [false, undefined, 2],
      [true, 2, 2],
    ])
  })

  test("an agent's usual reply: heading, prose, a list, fenced code with its language, a quote", () => {
    const blocks = parseMarkdown(
      [
        "## Plan",
        "First line",
        "second line",
        "",
        "- one",
        "  - nested",
        "2. two",
        "",
        "```ts",
        "const a = 1",
        "",
        "```",
        "> note",
      ].join("\n"),
    )
    expect(blocks.map((b) => b.t)).toEqual(["heading", "para", "list", "list", "code", "quote"])
    expect(blocks[4]).toEqual({ t: "code", lang: "ts", v: "const a = 1\n" })
    const bullets = blocks[2]
    expect(bullets?.t === "list" && bullets.items.map((i) => i.depth)).toEqual([0, 1])
  })

  test("an unclosed fence runs to the end, and a fence's own Markdown is left alone", () => {
    const blocks = parseMarkdown("```\n# not a heading\n**not bold**")
    expect(blocks).toEqual([{ t: "code", lang: "", v: "# not a heading\n**not bold**", open: true }])
  })

  test("a pipe table keeps its rows and drops the divider row", () => {
    const [table] = parseMarkdown("| a | b |\n|---|---|\n| 1 | 2 |")
    expect(table?.t === "table" && table.rows.length).toBe(2)
  })
})

describe("parseInline", () => {
  test("code, bold and italic, but not a snake_case word", () => {
    expect(parseInline("run `ls` **now** *ok* snake_case_name").map((n) => n.t)).toEqual([
      "text",
      "code",
      "text",
      "bold",
      "text",
      "em",
      "text",
    ])
  })

  test("only http(s) links become links; the sentence's closing dot is not part of a bare address", () => {
    const nodes = parseInline("[x](https://a.dev/p) [bad](javascript:alert(1)) see https://b.dev/q.")
    const hrefs = nodes.flatMap((n) => (n.t === "link" ? [n.href] : []))
    expect(hrefs).toEqual(["https://a.dev/p", "https://b.dev/q"])
    expect(JSON.stringify(nodes)).not.toContain('"href":"javascript')
  })

  test("HTML is plain text, never markup", () => {
    expect(parseInline("<script>x</script>")).toEqual([{ t: "text", v: "<script>x</script>" }])
  })
})

describe("task lists", () => {
  test("GFM `[ ]` / `[x]` items carry done, in any list marker and depth; plain `[` text stays text", () => {
    const [bullets, numbered] = parseMarkdown("- [x] a\n  * [ ] b\n- [link](https://x.io)\n\n1. [X] c")
    const done = (b: unknown) => (b as unknown as { items: { done?: boolean }[] }).items.map((i) => i.done)
    expect(done(bullets)).toEqual([true, false, undefined])
    expect(done(numbered)).toEqual([true])
    expect((bullets as unknown as { items: { c: unknown }[] }).items[0]?.c).toEqual([{ t: "text", v: "a" }])
  })
})

describe("links to files on this computer", () => {
  const href = (source: string) => {
    const node = parseInline(source)[0]
    return node?.t === "link" ? node.href : null
  }
  test("an absolute path becomes a file mention; a line number is dropped; angle brackets allow spaces", () => {
    expect(href("[r](/Users/me/Codex/report.md)")).toBe(
      `rove://file/${encodeURIComponent("/Users/me/Codex/report.md")}`,
    )
    expect(href("[a](/r/src/a.ts:12)")).toBe(`rove://file/${encodeURIComponent("/r/src/a.ts")}`)
    expect(href("[a](/r/src/a.ts:12:4)")).toBe(`rove://file/${encodeURIComponent("/r/src/a.ts")}`)
    expect(href("[a](/r/src/a.ts#L12-L20)")).toBe(`rove://file/${encodeURIComponent("/r/src/a.ts")}`)
    expect(href("[n](</Users/me/my file.md>)")).toBe(`rove://file/${encodeURIComponent("/Users/me/my file.md")}`)
  })
  test("a protocol-relative or relative target stays text", () => {
    expect(href("[x](//evil.example/a)")).toBeNull()
    expect(href("[x](docs/a.md)")).toBeNull()
  })
})
