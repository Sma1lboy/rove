/** `$…$`, `$$…$$`, `\(…\)` and `\[…\]` as parsed Markdown: code, links and `\$` keep their own meaning. */
import type { Options } from "mdast-util-from-markdown"

type Extension = NonNullable<Options["extensions"]>[number]
type Construct = Extract<NonNullable<Extension["flow"]>[number], { tokenize: unknown }>
type Tokenizer = Construct["tokenize"]
type State = ReturnType<Tokenizer>

/** Longer than this stays as typed: KaTeX on a huge input freezes the page. */
export const MAX_TEX = 5000

const DOLLAR = 36
const BACKSLASH = 92
const BACKTICK = 96
const TEX = "tex" as "data"
const DATA = "texData" as "data"
const EOL = "lineEnding" as const

const isEol = (code: number | null): boolean => code !== null && code < -2
const isSpace = (code: number | null): boolean => code === null || code === 32 || code < 0
const WORD = /[A-Za-z0-9{(]/

/** `\[1\]` mid-sentence is an escaped bracket, not a formula. */
const looksLikeTex = (body: string): boolean => /[\\^_=+\-*/<>|{}]/.test(body)
/** Two prices in one Chinese sentence are not a formula. */
const isProse = (body: string): boolean => /[\u2e80-\u9fff\uff00-\uffef]/.test(body) && !body.includes("\\")

function construct(flow: boolean): Construct {
  const tokenize: Tokenizer = function (effects, ok, nok) {
    const self = this
    let close = 0
    let double = false
    let body = ""
    let last: number | null = null

    function start(code: number | null): State | undefined {
      effects.enter(TEX)
      effects.enter(DATA)
      effects.consume(code)
      if (code === DOLLAR) {
        close = DOLLAR
        return secondDollar
      }
      return opener
    }
    function secondDollar(code: number | null): State | undefined {
      if (code === DOLLAR) {
        double = true
        effects.consume(code)
        return inside
      }
      if (flow || isSpace(code) || code === 123) return nok(code)
      return inside(code)
    }
    function opener(code: number | null): State | undefined {
      if (code !== 91 && (flow || code !== 40)) return nok(code)
      double = code === 91
      close = double ? 93 : 41
      effects.consume(code)
      return inside
    }
    function take(code: number | null): void {
      effects.consume(code)
      if (code !== null && code > 0) body += String.fromCharCode(code)
      last = code
    }
    function inside(code: number | null): State | undefined {
      if (code === null || body.length > MAX_TEX) return nok(code)
      if (isEol(code)) {
        effects.exit(DATA)
        effects.enter(EOL)
        effects.consume(code)
        effects.exit(EOL)
        return lineStart
      }
      if (code === BACKSLASH) {
        take(code)
        return escaped
      }
      if (code === DOLLAR && close === DOLLAR) {
        effects.consume(code)
        if (double) return closingDollar
        return isSpace(last) ? nok : afterDollar
      }
      if (code === BACKTICK && close === DOLLAR && !double) return nok(code)
      take(code)
      return inside
    }
    function escaped(code: number | null): State | undefined {
      if (code === null || isEol(code)) return inside(code)
      if (code === close && close !== DOLLAR) {
        body = body.slice(0, -1)
        effects.consume(code)
        if (flow) return trailing
        const mid = double && !looksLikeTex(body)
        return mid ? nok : done
      }
      // a second opener means the first one was never closed
      if (close !== DOLLAR && (code === 40 || code === 91)) return nok(code)
      take(code)
      return inside
    }
    function closingDollar(code: number | null): State | undefined {
      if (code !== DOLLAR) return nok(code)
      effects.consume(code)
      return flow ? trailing : done
    }
    function afterDollar(code: number | null): State | undefined {
      if ((code !== null && code > 0 && WORD.test(String.fromCharCode(code))) || isProse(body)) return nok(code)
      return done(code)
    }
    function done(code: number | null): State | undefined {
      if (!body.trim()) return nok(code)
      effects.exit(DATA)
      effects.exit(TEX)
      return ok(code)
    }
    function trailing(code: number | null): State | undefined {
      if (code === 32 || code === -1 || code === -2) {
        effects.consume(code)
        return trailing
      }
      return code === null || isEol(code) ? done(code) : nok(code)
    }
    function lineStart(code: number | null): State | undefined {
      if (self.parser.lazy[self.now().line]) return nok(code)
      effects.enter(DATA)
      body += "\n"
      return indent(code)
    }
    function indent(code: number | null): State | undefined {
      if (code === 32 || code === -1 || code === -2) {
        effects.consume(code)
        return indent
      }
      // a blank line ends a paragraph in TeX too
      return code === null || isEol(code) ? nok(code) : inside(code)
    }
    return start
  }
  return {
    tokenize,
    ...(flow
      ? { concrete: true }
      : {
          // no start in the middle of a `$$` run that already failed
          previous(code) {
            return code !== DOLLAR || this.events.at(-1)?.[1].type === "characterEscape"
          },
        }),
  }
}

const flow = construct(true)
const text = construct(false)
export const texSyntax: Extension = {
  flow: { [DOLLAR]: flow, [BACKSLASH]: flow },
  text: { [DOLLAR]: text, [BACKSLASH]: text },
}

interface TexNode {
  type: "tex"
  value: string
  data: { hName: string; hProperties: Record<string, unknown> }
}

const lines = new WeakMap<object, string[]>()

type FromMarkdown = Extract<NonNullable<Options["mdastExtensions"]>[number], { enter?: unknown }>
type Handle = NonNullable<NonNullable<FromMarkdown["enter"]>["data"]>

const enterTex: Handle = function (token) {
  const node: TexNode = { type: "tex", value: "", data: { hName: "rove-tex", hProperties: {} } }
  lines.set(node, [])
  this.enter(node as never, token)
}
const exitData: Handle = function (token) {
  lines.get(this.stack.at(-1) as object)?.push(this.sliceSerialize(token))
}
const exitTex: Handle = function (token) {
  const node = this.stack.at(-1) as unknown as TexNode
  const raw = (lines.get(node) ?? []).join("\n").trimEnd()
  const delimiter = raw.startsWith("$") && !raw.startsWith("$$") ? 1 : 2
  node.value = raw.slice(delimiter, -delimiter).trim()
  node.data.hProperties = { tex: node.value, raw, display: raw.startsWith("$$") || raw.startsWith("\\[") }
  this.exit(token)
}

const texFromMarkdown = {
  enter: { tex: enterTex },
  exit: { tex: exitTex, texData: exitData },
} as FromMarkdown

export function remarkTex(this: { data(): unknown }) {
  const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] }
  data.micromarkExtensions = [...(data.micromarkExtensions ?? []), texSyntax]
  data.fromMarkdownExtensions = [...(data.fromMarkdownExtensions ?? []), texFromMarkdown]
}
