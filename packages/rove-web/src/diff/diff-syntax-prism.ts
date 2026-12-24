import "./prism-manual.ts"
import Prism from "./prism-global.ts"
import "prismjs/components/prism-typescript.js"
import "prismjs/components/prism-jsx.js"
import "prismjs/components/prism-tsx.js"
import "prismjs/components/prism-json.js"
import "prismjs/components/prism-bash.js"
import "prismjs/components/prism-python.js"
import "prismjs/components/prism-go.js"
import "prismjs/components/prism-rust.js"
import "prismjs/components/prism-yaml.js"
import "prismjs/components/prism-toml.js"
import "prismjs/components/prism-markdown.js"
import "prismjs/components/prism-c.js"
import "prismjs/components/prism-cpp.js"
import "prismjs/components/prism-java.js"
import "prismjs/components/prism-kotlin.js"
import "prismjs/components/prism-swift.js"
import "prismjs/components/prism-ruby.js"
import "prismjs/components/prism-sql.js"
import "prismjs/components/prism-scss.js"
import "prismjs/components/prism-graphql.js"
import "prismjs/components/prism-docker.js"
import "prismjs/components/prism-makefile.js"
import "prismjs/components/prism-zig.js"
import "prismjs/components/prism-elixir.js"
import type { Span, SyntaxKind } from "./diff-syntax.ts"

const markdown = Prism.languages.markdown as Record<string, unknown>
for (const uncoloured of ["bold", "italic", "strike"]) delete markdown[uncoloured]
const [underlined] = markdown.title as Prism.TokenObject[]
Object.assign(underlined ?? {}, { pattern: /(^[ \t]*)\S.*(?:\n|\r\n?)(?:==+|--+)(?=[ \t]*$)/m, lookbehind: true })

const KIND: Readonly<Record<string, SyntaxKind>> = {
  comment: "comment",
  prolog: "comment",
  doctype: "comment",
  string: "string",
  char: "string",
  "template-string": "string",
  regex: "string",
  "attr-value": "string",
  url: "string",
  keyword: "keyword",
  boolean: "keyword",
  atrule: "keyword",
  important: "keyword",
  selector: "keyword",
  number: "number",
  constant: "number",
  function: "function",
  "function-variable": "function",
  method: "function",
  "class-name": "type",
  builtin: "type",
  tag: "type",
  namespace: "type",
  operator: "operator",
}

const kindOf = (token: Prism.Token): SyntaxKind | undefined => {
  const alias = Array.isArray(token.alias) ? token.alias : token.alias ? [token.alias] : []
  for (const name of [token.type, ...alias]) if (KIND[name]) return KIND[name]
  return undefined
}

export function highlightLines(lang: string, lines: readonly string[]): Span[][] {
  const grammar = Prism.languages[lang]
  const out: Span[][] = lines.map(() => [])
  if (!grammar) return out
  let line = 0
  let col = 0
  const walk = (stream: Prism.TokenStream, kind: SyntaxKind | undefined) => {
    if (typeof stream === "string") {
      for (const [n, piece] of stream.split("\n").entries()) {
        if (n > 0) {
          line++
          col = 0
        }
        if (kind && piece) out[line]?.push({ from: col, to: col + piece.length, kind })
        col += piece.length
      }
      return
    }
    if (Array.isArray(stream)) for (const part of stream) walk(part, kind)
    else walk(stream.content, kindOf(stream) ?? kind)
  }
  walk(Prism.tokenize(lines.join("\n"), grammar), undefined)
  return out
}
