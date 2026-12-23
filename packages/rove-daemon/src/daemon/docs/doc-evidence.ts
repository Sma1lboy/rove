import { basename } from "node:path"
import type { OpenVersion } from "./doc-history.ts"

const MIN_LINE_CHARS = 4
const MIN_COMMAND_LINE_CHARS = 8
const LINES_LOOKED_FOR = 200
const SEARCH_KEY = /^(?:pattern|query|regex|glob|description)$/i
const TEXT_KEY = /^(?:old|new|content|text|file_?text|insert|replac|patch|diff)/i
const PATCH = /^\*\*\* (?:Begin Patch|(?:Update|Add|Delete) File)|^@@ .*@@/m
const NOWHERE = /(?:\d|&)?>>?\s*(?:\/dev\/null|&\d)/g
const EDITORS = /\btee\b|\b(?:sed|perl)\b.* -[a-z]*i|\b(?:python[\d.]*|node|bun|deno|ruby)\b|\bapply\w*\b/i
const MOVES = /\b(?:mv|move\w*|rename\w*)\b/i

interface Piece {
  readonly key: string
  readonly text: string
}

function piecesOf(value: unknown, key = ""): Piece[] {
  if (typeof value === "string") return SEARCH_KEY.test(key) ? [] : [{ key, text: value }]
  if (Array.isArray(value)) return value.flatMap((item) => piecesOf(item, key))
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => piecesOf(v, k))
  return []
}

const unescaped = (text: string): string =>
  text.replace(/\\(n|t|"|\\)/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : c))
const quoted = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const linesOf = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim())

function onlyIn(text: string, other: string): Set<string> {
  const had = new Set(linesOf(other))
  return new Set(linesOf(text).filter((line) => line.length >= MIN_LINE_CHARS && !had.has(line)))
}

const writesTo = (command: string, name: string): boolean =>
  EDITORS.test(command) ||
  new RegExp(`(?<![=-])>>?\\s*(?:"[^"]*|'[^']*|(?:["'][^"']*["'])?[^\\s"'|;&]*)${quoted(name)}`).test(command)

const removes = (command: string, name: string): boolean =>
  new RegExp(`\\b(?:rm|unlink\\w*|trash|mv|del|remove\\w*|rename\\w*)\\b[^|;&\\n]*${quoted(name)}`, "i").test(command)

export function callExplains(input: unknown, folder: string, change: OpenVersion): boolean {
  const { version, previous, before, after } = change
  const { name } = version
  const pieces = piecesOf(input).flatMap(({ key, text }) => {
    const plain = unescaped(text)
    return plain === text
      ? [{ key, text }]
      : [
          { key, text },
          { key, text: plain },
        ]
  })
  const mentions = (words: string) => pieces.some(({ text }) => text.includes(words))
  if (!mentions(basename(folder)) || !mentions(name)) return false

  const patches = pieces.filter(({ text }) => PATCH.test(text))
  const texts = pieces.filter(({ key, text }) => TEXT_KEY.test(key) && !PATCH.test(text))
  const commands = pieces
    .filter(({ key, text }) => !TEXT_KEY.test(key) && !PATCH.test(text))
    .map(({ text }) => text.replace(NOWHERE, " "))

  if (version.action === "deleted")
    return (
      commands.some((command) => removes(command, name)) ||
      patches.some(({ text }) => new RegExp(`^\\*\\*\\* Delete File:.*${quoted(name)}`, "m").test(text))
    )
  if (previous && previous.name !== name) {
    const both = ({ text }: Piece) => text.includes(previous.name) && text.includes(name)
    if (patches.some(both) || commands.some((text) => MOVES.test(text) && both({ key: "", text }))) return true
  }

  const added = onlyIn(after, before)
  const removed = onlyIn(before, after)
  const came = (text: string) => text.trim().length > 1 && after.includes(text) && !before.includes(text)
  if (
    texts.some(({ key, text }) =>
      /^old/i.test(key)
        ? (text.trim().length > 1 && before.includes(text) && !after.includes(text)) ||
          linesOf(text).some((line) => removed.has(line))
        : came(text) || linesOf(text).some((line) => added.has(line)),
    ) ||
    patches.some(({ text }) =>
      text
        .split(/\r?\n/)
        .some((line) => (line[0] === "+" ? added : line[0] === "-" ? removed : null)?.has(line.slice(1).trim())),
    )
  )
    return true
  const looked = [...added]
    .filter((line) => line.length >= MIN_COMMAND_LINE_CHARS)
    .sort((a, b) => b.length - a.length)
    .slice(0, LINES_LOOKED_FOR)
  return commands.some((command) => writesTo(command, name) && looked.some((line) => command.includes(line)))
}
