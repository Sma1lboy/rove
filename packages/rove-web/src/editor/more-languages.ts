import { LanguageDescription, StreamLanguage } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { json } from "@codemirror/legacy-modes/mode/javascript"
import { simpleMode } from "@codemirror/legacy-modes/mode/simple-mode"
import type { Extension } from "@codemirror/state"
import { tags } from "@lezer/highlight"

const words = (list: string): RegExp => new RegExp(`(?:${list.split(" ").join("|")})\\b`)
const NUMBER = { regex: /0[xob][\da-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/, token: "number" }
const NAME = { regex: /[A-Za-z_]\w*/, token: null }
const TEXT = { regex: /"(?:[^"\\]|\\.)*"?/, token: "string" }
const HASH = { regex: /#.*/, token: "comment" }
const SLASHES = { regex: /\/\/.*/, token: "comment" }
const TYPE = { regex: /[A-Z]\w*/, token: "typeName" }
const TRUTH = { regex: words("true false null nil undefined"), token: "bool" }

const makefile = simpleMode({
  start: [
    HASH,
    {
      regex: /(?:-?include|define|endef|ifeq|ifneq|ifdef|ifndef|else|endif|export|unexport|override|vpath)\b/,
      sol: true,
      token: "keyword",
    },
    { regex: /[\w./%-]+(?=[^=:]*:(?!=))/, sol: true, token: "propertyName" },
    { regex: /[\w.-]+(?=\s*(?:[:+?!]?=|::=))/, sol: true, token: "propertyName" },
    { regex: /\$\$?[@%<^+*?]|\$[({][^)}]*[)}]|\$\$?\w+/, token: "typeName" },
    TEXT,
    { regex: /'[^']*'?/, token: "string" },
    { regex: /[:+?!]?=|::?/, token: "operator" },
    { regex: /[\w./-]+/, token: null },
  ],
})

const zig = simpleMode({
  start: [
    SLASHES,
    { regex: /\\\\.*/, token: "string" },
    TEXT,
    { regex: /'(?:[^'\\]|\\.)+'?/, token: "string" },
    { regex: /@\w+/, token: "propertyName" },
    {
      regex: words(
        "addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while",
      ),
      token: "keyword",
    },
    TRUTH,
    {
      regex: /(?:[iu]\d+|f(?:16|32|64|80|128)|[iu]size|bool|void|noreturn|type|anyerror|anyopaque)\b/,
      token: "typeName",
    },
    NUMBER,
    { regex: /[a-z_]\w*(?=\()/, token: "propertyName" },
    TYPE,
    NAME,
    { regex: /[-+*/%=<>!&|^~?.]+/, token: "operator" },
  ],
})

const elixir = simpleMode({
  start: [
    HASH,
    { regex: /(?:~[sSrRcCwW])?"""/, token: "string", next: "heredoc" },
    TEXT,
    { regex: /'(?:[^'\\]|\\.)*'?/, token: "string" },
    { regex: /@\w+/, token: "meta" },
    {
      regex: words(
        "def defp defmodule defmacro defmacrop defstruct defprotocol defimpl defguard defexception defdelegate do end fn case cond if else unless for with when and or not in try rescue catch after raise import alias use require quote unquote receive",
      ),
      token: "keyword",
    },
    TRUTH,
    { regex: /[a-z_]\w*[?!]?:(?!:)/, token: "propertyName" },
    { regex: /:(?:[A-Za-z_]\w*[?!]?|"[^"]*")/, token: "bool" },
    NUMBER,
    TYPE,
    { regex: /[a-z_]\w*[?!]?(?=\()/, token: "propertyName" },
    { regex: /[a-z_]\w*[?!]?/, token: null },
    { regex: /[-+*/=<>!&|^~.]+/, token: "operator" },
  ],
  heredoc: [
    { regex: /"""/, token: "string", next: "start" },
    { regex: /(?:[^"]|"(?!""))+/, token: "string" },
  ],
})

const graphql = simpleMode({
  start: [
    HASH,
    { regex: /"""/, token: "string", next: "block" },
    TEXT,
    { regex: /@\w+/, token: "meta" },
    { regex: /\$\w+/, token: "propertyName" },
    {
      regex: words(
        "query mutation subscription fragment on type interface union enum input scalar schema extend implements directive repeatable",
      ),
      token: "keyword",
    },
    TRUTH,
    NUMBER,
    TYPE,
    { regex: /[a-z_]\w*(?=\s*[(:])/, token: "propertyName" },
    NAME,
    { regex: /[!=|&:]|\.\.\./, token: "operator" },
  ],
  block: [
    { regex: /"""/, token: "string", next: "start" },
    { regex: /(?:[^"]|"(?!""))+/, token: "string" },
  ],
})

const OWN = [
  [/^(?:GNU)?makefile$|\.mk$/i, makefile],
  [/\.zig$|\.zon$/i, zig],
  [/\.exs?$/i, elixir],
  [/\.(?:graphqls?|gql)$/i, graphql],
  [/\.(?:jsonc|json5)$|^(?:ts|js)config(?:\..+)?\.json$/i, { ...json, tokenTable: { property: tags.propertyName } }],
] as const

export async function loadLanguage(name: string): Promise<Extension> {
  const own = OWN.find(([names]) => names.test(name))
  if (own) return StreamLanguage.define(own[1])
  const found = /\.(?:svelte|astro)$/i.test(name)
    ? LanguageDescription.matchLanguageName(languages, "html")
    : LanguageDescription.matchFilename(languages, name)
  return (await found?.load()) ?? []
}
