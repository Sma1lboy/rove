import assert from "node:assert/strict"
import { test } from "node:test"
import { comments, mayHaveComment, strip } from "./comment-gate.mjs"

test("finds comments and leaves strings, regexes, JSX text and directives alone", () => {
  const src = [
    "/** @jsxImportSource @opentui/react */",
    "/** doc */",
    "// biome-ignore lint/x: reason",
    'const url = "http://a/b" // trailing',
    "const re = /\\/\\/x/",
    "const tpl = `// not ${1 /* inner */} one`",
    "const el = <p>// text {/* gone */}</p>",
    "const m = import(/* @vite-ignore */ url)",
    "// @ts-expect-error wrong on purpose",
    "const n: string = 1",
  ].join("\n")
  assert.deepEqual(
    comments(src).map((c) => c.text),
    ["/** doc */", "// trailing", "/* inner */", "{/* gone */}"],
  )
})

test("a doc comment carrying knip's @public shrinks to the tag; JSX-wrapped and license comments stay", () => {
  const src = [
    "/*! lib 1.0 @license */",
    "/**",
    " * What it does.",
    " * @public",
    " */",
    "export const a = <p>{/* biome-ignore lint/x: reason */}</p>",
    "",
  ].join("\n")
  assert.equal(
    strip(src, "x.tsx"),
    [
      "/*! lib 1.0 @license */",
      "/** @public */",
      "export const a = <p>{/* biome-ignore lint/x: reason */}</p>",
      "",
    ].join("\n"),
  )
})

test("strip keeps a NUL byte that is part of the source", () => {
  assert.equal(strip('const k = [a, b].join("\u0000") // key\n', "x.ts"), 'const k = [a, b].join("\u0000")\n')
})

test("strip deletes comment-only lines and trims the rest", () => {
  const src = ["/**", " * doc", " */", "const a = 1 // why", "", "  // gone", "const b = `// kept`", ""].join("\n")
  assert.equal(strip(src, "x.ts"), ["const a = 1", "", "const b = `// kept`", ""].join("\n"))
})

test("fast-path prefilter skips directive-only files but catches trailing comments after directive strings", () => {
  assert.equal(mayHaveComment("export const x = 1\n"), false)
  assert.equal(mayHaveComment("// biome-ignore lint/x: ok\nexport const x = 1\n"), false)
  assert.equal(mayHaveComment('const s = "// biome-ignore" // real\n'), true)
  assert.deepEqual(
    comments('const s = "// biome-ignore" // real\n', "x.ts").map((c) => c.text),
    ["// real"],
  )
})
