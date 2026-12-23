import { Fragment, type ReactNode, useEffect, useState } from "react"
import type { Span } from "../../diff/diff-syntax.ts"
import { requireChunk } from "../../lib/chunk-load.ts"
import { SYNTAX_INK } from "../../ui/review/diff-row.ts"

const GRAMMARS: Readonly<Record<string, string>> = {
  ipython: "python",
  ipython3: "python",
  python3: "python",
  sagemath: "python",
  js: "javascript",
  ts: "typescript",
  sh: "bash",
  shell: "bash",
  html: "markup",
  svg: "markup",
  "c++": "cpp",
}
const MOST_COLOURED = 200_000

export function grammarOf(language: string, source: string): string {
  const magic = /^\s*%%(\w+)/.exec(source)?.[1]?.toLowerCase()
  const known = magic && /^(?:bash|sh|html|svg|javascript|js|sql|ruby|markdown|latex)$/.test(magic)
  const name = known ? magic : language
  return GRAMMARS[name] ?? name
}

function coloured(line: string, spans: readonly Span[]): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const { from, to, kind } of spans) {
    if (from > at) out.push(line.slice(at, from))
    out.push(
      <span key={from} className={SYNTAX_INK[kind]}>
        {line.slice(from, to)}
      </span>,
    )
    at = to
  }
  out.push(line.slice(at))
  return out
}

export function CodeText({ source, language, near }: { source: string; language: string; near: boolean }): ReactNode {
  const [spans, setSpans] = useState<{ readonly source: string; readonly lines: readonly Span[][] } | null>(null)
  const grammar = grammarOf(language, source)
  useEffect(() => {
    if (!near || source.length > MOST_COLOURED) return
    let live = true
    requireChunk(import("../../diff/diff-syntax-prism.ts")).then(
      ({ highlightLines }) => live && setSpans({ source, lines: highlightLines(grammar, source.split("\n")) }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [near, source, grammar])
  if (spans?.source !== source) return source
  return source.split("\n").map((line, n) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a line's number is its identity
    <Fragment key={n}>
      {n > 0 && "\n"}
      {coloured(line, spans.lines[n] ?? [])}
    </Fragment>
  ))
}
