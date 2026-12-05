#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const HELP = `Comment-free paths (.claude/skills/delete-comment/SKILL.md, docs/adr/0004).
  node scripts/comment-gate.mjs                 fail on any comment under a CLEAN path
  node scripts/comment-gate.mjs --files <file>… the same, for just these files
  node scripts/comment-gate.mjs --list  <path>  print every comment with the code line it sits on
  node scripts/comment-gate.mjs --strip <path>  delete them (tool directives stay)
  node scripts/comment-gate.mjs --count [path]  comment lines per package
  node scripts/comment-gate.mjs --verify [base] fail unless every file changed since base (default origin/main) compiles to the same JavaScript`

export const CLEAN = ["packages/", "scripts/", ":(exclude)packages/rove-plugin-sdk/"]

const SOURCE = /\.(tsx?|mts|jsx?|mjs)$/
const checked = (f) => SOURCE.test(f) && !/\.d\.[cm]?ts$|\.(generated|gen|min)\.|\/vendor\//.test(f)
const DIRECTIVE =
  /^(\/\/\/\s*<|\/\*!|\/(?:\/|\*+)\s*(biome-ignore|@ts-|eslint-|prettier-ignore|v8 ignore|c8 ignore|istanbul ignore|@vitest-environment|@jsx|@public|@vite-ignore|webpack[A-Z]|[@#]__|silent-catch-ok:|ui-ok:|act-ok:))/

let cachedTs = null
function getTs() {
  if (!cachedTs) cachedTs = createRequire(new URL("../packages/rove-client/package.json", import.meta.url))("typescript")
  return cachedTs
}

export function mayHaveComment(text) {
  let i = 0
  const n = text.length
  while (i < n) {
    const slash = text.indexOf("/", i)
    if (slash === -1 || slash + 1 >= n) return false
    const next = text.charCodeAt(slash + 1)
    if (next === 47 || next === 42) {
      if (DIRECTIVE.test(text.slice(slash, slash + 64))) {
        i = slash + 2
        continue
      }
      return true
    }
    i = slash + 1
  }
  return false
}

export function comments(text, file = "x.tsx") {
  if (!mayHaveComment(text)) return []
  const ts = getTs()
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const found = new Map()
  const jsxText = []
  const add = (pos, end) => found.set(pos, { pos, end, text: text.slice(pos, end) })
  const slashes = []
  for (let i = 0; i < text.length; ) {
    const s = text.indexOf("/", i)
    if (s === -1 || s + 1 >= text.length) break
    const next = text.charCodeAt(s + 1)
    if (next === 47 || next === 42) {
      slashes.push(s)
      i = s + 2
    } else {
      i = s + 1
    }
  }
  const hasSlash = (a, b) => {
    let lo = 0
    let hi = slashes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (slashes[mid] < a) lo = mid + 1
      else hi = mid
    }
    return lo < slashes.length && slashes[lo] + 1 < b
  }
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.JsxText) return void jsxText.push([node.pos, node.end])
    if (node.kind === ts.SyntaxKind.JsxExpression && !node.expression) return void add(node.getStart(sf), node.end)
    if (!hasSlash(node.pos, node.end + 2)) {
      const nl = text.indexOf("\n", node.end)
      if (!hasSlash(node.end, nl === -1 ? text.length : nl)) return
    }
    const kids = node.getChildren(sf)
    if (kids.length === 0) {
      for (const r of ts.getLeadingCommentRanges(text, node.pos) ?? []) add(r.pos, r.end)
      for (const r of ts.getTrailingCommentRanges(text, node.end) ?? []) add(r.pos, r.end)
    }
    for (const kid of kids) visit(kid)
  }
  visit(sf)
  return [...found.values()]
    .filter((c) => !jsxText.some(([a, b]) => c.pos >= a && c.pos < b))
    .filter((c) => !DIRECTIVE.test(c.text.replace(/^\{\s*/, "")))
    .sort((a, b) => a.pos - b.pos)
    .map((c) => ({ ...c, line: sf.getLineAndCharacterOfPosition(c.pos).line + 1 }))
}

export function strip(text, file) {
  const mark = ["\uE000", "\uE001", "\uE002"].find((m) => !text.includes(m))
  let out = text
  for (const c of comments(text, file).reverse())
    out = out.slice(0, c.pos) + (/^\/\*\*[^]*@public\b/.test(c.text) ? "/** @public */" : mark) + out.slice(c.end)
  return out
    .split("\n")
    .filter((line) => !line.includes(mark) || line.replaceAll(mark, "").trim() !== "")
    .map((line) => (line.includes(mark) ? line.replaceAll(mark, "").trimEnd() : line))
    .join("\n")
}

const lineCount = (cs) => cs.reduce((n, c) => n + c.text.split("\n").length, 0)

async function readCandidates(list) {
  const BATCH = 128
  const out = []
  for (let i = 0; i < list.length; i += BATCH) {
    const chunk = list.slice(i, i + BATCH)
    const texts = await Promise.all(chunk.map((f) => readFile(f, "utf8")))
    for (let j = 0; j < chunk.length; j++) {
      if (mayHaveComment(texts[j])) out.push([chunk[j], texts[j]])
    }
  }
  return out
}

const isEntry = process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntry) {
  const [mode, ...paths] = process.argv.slice(2)
  if (mode === "--help") {
    console.log(HELP)
    process.exit(0)
  }
  const files = (under) =>
    execFileSync("git", ["ls-files", "--", ...under], { encoding: "utf8", maxBuffer: 64 << 20 })
      .split("\n")
      .filter(checked)
  const read = (f) => readFileSync(f, "utf8")

  if (mode === "--list") {
    for (const f of files(paths)) {
      const text = read(f)
      const lines = text.split("\n")
      const blocks = []
      for (const c of comments(text, f)) {
        const last = blocks.at(-1)
        const lineComment = c.text.startsWith("//")
        if (last && lineComment && last.lineComment && c.line === last.end + 1) {
          last.text += `\n${c.text}`
          last.end = c.line
        } else blocks.push({ line: c.line, end: c.line + c.text.split("\n").length - 1, text: c.text, lineComment })
      }
      for (const b of blocks) console.log(`${f}:${b.line}\n${b.text}\n  → ${(lines[b.end] ?? "").trim()}\n`)
    }
  } else if (mode === "--strip") {
    for (const f of files(paths)) {
      const text = read(f)
      const next = strip(text, f)
      if (next !== text) writeFileSync(f, next)
    }
  } else if (mode === "--verify") {
    const ts = getTs()
    const git = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20 })
    const base = git(["merge-base", paths[0] ?? "origin/main", "HEAD"]).trim()
    const js = (text, f) =>
      ts
        .transpileModule(text, {
          fileName: f,
          compilerOptions: { removeComments: true, target: 99, module: 99, jsx: 1 },
        })
        .outputText.replace(/\s+/g, "")
        .replace(/,(?=[\])}])/g, "")
    const changed = git(["diff", "--name-only", "--diff-filter=M", base]).split("\n")
    const differs = changed.filter((f) => checked(f) && js(git(["show", `${base}:${f}`]), f) !== js(read(f), f))
    for (const f of differs) console.error(`${f}: compiles to different JavaScript than at ${base.slice(0, 10)}`)
    console.log(`${changed.filter(checked).length} changed source files, ${differs.length} differ`)
    process.exit(differs.length ? 1 : 0)
  } else if (mode === "--count") {
    const per = {}
    for (const [f, text] of await readCandidates(files(paths.length ? paths : ["packages/", "scripts/"]))) {
      const key = f.split("/").slice(0, 2).join("/")
      per[key] = (per[key] ?? 0) + lineCount(comments(text, f))
    }
    for (const [k, n] of Object.entries(per)) console.log(`${String(n).padStart(6)}  ${k}`)
    console.log(`${String(Object.values(per).reduce((a, b) => a + b, 0)).padStart(6)}  total`)
  } else {
    let bad = 0
    for (const [f, text] of await readCandidates(mode === "--files" ? paths.filter(checked) : files(CLEAN)))
      for (const c of comments(text, f)) {
        console.error(`${f}:${c.line}: comment in a comment-free path: ${c.text.split("\n")[0].slice(0, 80)}`)
        bad++
      }
    if (bad)
      console.error("Say it in the code, or record the decision in docs/adr. .claude/skills/delete-comment/SKILL.md")
    process.exit(bad ? 1 : 0)
  }
}
