import { expect, test } from "bun:test"
import { HighlightStyle, ensureSyntaxTree, language } from "@codemirror/language"
import { EditorState } from "@codemirror/state"
import { tags } from "@lezer/highlight"
import { highlightTree } from "@lezer/highlight"
import { languageFor } from "../../src/editor/language.ts"

const STYLE = HighlightStyle.define([
  { tag: tags.comment, class: "comment" },
  { tag: tags.keyword, class: "keyword" },
  { tag: tags.string, class: "string" },
  { tag: tags.tagName, class: "tag" },
])

const files: [name: string, text: string, want: Record<string, string>][] = [
  [
    "Makefile",
    '# all\nifeq (a,b)\nall: build\n\techo "hi"\nendif\n',
    { comment: "# all", keyword: "ifeq", string: '"hi"' },
  ],
  [
    "App.svelte",
    '<script>\nconst a = "x"\n</script>\n<p>{a}</p>\n',
    { tag: "script", keyword: "const", string: '"x"' },
  ],
  ["main.zig", '// hi\nconst x: u8 = "a";\n', { comment: "// hi", keyword: "const", string: '"a"' }],
  [
    "app.ex",
    '# hi\ndefmodule A do\n  @doc """\n  # words\n  """\nend\n',
    { comment: "# hi", keyword: "defmodule", string: '"""' },
  ],
  [
    "schema.graphql",
    '# hi\ntype A { b(c: Int = 1): String }\n"""\nwords\n"""\n',
    { comment: "# hi", keyword: "type", string: "words" },
  ],
  ["a.jsonc", '{\n  // hi\n  "a": "b"\n}\n', { comment: "// hi", string: '"b"' }],
  ["tsconfig.json", '{ /* hi */ "a": "b" }\n', { comment: "/* hi */" }],
  ["a.py", "# hi\nimport os\n", { comment: "# hi", keyword: "import" }],
]

for (const [name, text, want] of files)
  test(`${name} has colours in the editor`, async () => {
    const state = EditorState.create({ doc: text, extensions: [await languageFor(name)] })
    expect(state.facet(language)).toBeTruthy()
    const tree = ensureSyntaxTree(state, text.length, 5000)
    const seen: Record<string, string[]> = {}
    if (tree)
      highlightTree(tree, STYLE, (from, to, kind) => {
        seen[kind] = [...(seen[kind] ?? []), text.slice(from, to).trim()]
      })
    for (const [kind, words] of Object.entries(want)) expect(seen[kind] ?? [], kind).toContain(words)
  })
