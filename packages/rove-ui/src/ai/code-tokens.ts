export type TokenKind = "plain" | "comment" | "string" | "keyword" | "number" | "call" | "key" | "add" | "del" | "meta"
export type Token = readonly [kind: TokenKind, text: string]

const WORDS = new Set(
  "abstract as async await break case catch class const continue debugger def default defer del delete do elif else enum except export extends false final finally fn for from func function go if impl implements import in instanceof interface is lambda let match mod mut new nil none not null of or package pass private protected pub public raise readonly return self static struct super switch then this throw trait true try type typeof undefined use var void while with yield None True False fi done esac local echo".split(
    " ",
  ),
)
const HASH = new Set(["py", "python", "sh", "bash", "zsh", "shell", "yaml", "yml", "toml", "ruby", "rb", "dockerfile"])
const PLAIN = new Set(["", "text", "txt", "plain", "plaintext", "output", "log"])
const ALIAS: Record<string, string> = {
  javascript: "js",
  typescript: "ts",
  python: "py",
  shell: "sh",
  bash: "sh",
  zsh: "sh",
  yml: "yaml",
  markdown: "md",
  rust: "rs",
}

export const languageLabel = (language = ""): string => ALIAS[language.toLowerCase()] ?? language.toLowerCase()

const SLASH = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/.source
const POUND = /#[^\n]*/.source
const REST =
  /("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\.|[^`\\])*`?)|(\b0x[\da-fA-F]+\b|\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_$][\w$]*)/
    .source

function lines(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]]
  for (const [kind, text] of tokens) {
    const parts = text.split("\n")
    parts.forEach((part, i) => {
      if (i > 0) out.push([])
      if (part) out.at(-1)?.push([kind, part])
    })
  }
  return out
}

function diffLines(code: string): Token[][] {
  return code.split("\n").map((line): Token[] => {
    if (!line) return []
    if (/^(\+\+\+|---|diff |index )/.test(line)) return [["meta", line]]
    if (line.startsWith("@@")) return [["comment", line]]
    if (line.startsWith("+")) return [["add", line]]
    if (line.startsWith("-")) return [["del", line]]
    return [["plain", line]]
  })
}

export function tokenize(code: string, language = ""): Token[][] {
  const lang = language.toLowerCase()
  if (PLAIN.has(lang)) return code.split("\n").map((line): Token[] => (line ? [["plain", line]] : []))
  if (lang === "diff" || lang === "patch") return diffLines(code)
  const json = lang === "json" || lang === "jsonc"
  const scan = new RegExp(`(${HASH.has(lang) ? POUND : SLASH})|${REST}`, "g")
  const out: Token[] = []
  const push = (kind: TokenKind, text: string) => {
    const last = out.at(-1)
    if (kind === "plain" && last?.[0] === "plain") out[out.length - 1] = ["plain", last[1] + text]
    else out.push([kind, text])
  }
  let at = 0
  for (const hit of code.matchAll(scan)) {
    const start = hit.index
    if (start > at) push("plain", code.slice(at, start))
    const text = hit[0]
    const [, comment, string, number, word] = hit
    const after = code.slice(start + text.length)
    const kind: TokenKind = comment
      ? "comment"
      : string
        ? (json || /^["']/.test(text)) && /^\s*:/.test(after) && !/^\s*::/.test(after)
          ? "key"
          : "string"
        : number
          ? "number"
          : word && WORDS.has(word)
            ? "keyword"
            : word && /^\s*\(/.test(after)
              ? "call"
              : "plain"
    push(kind, text)
    at = start + text.length
  }
  if (at < code.length) push("plain", code.slice(at))
  return lines(out)
}
