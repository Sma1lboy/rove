#!/usr/bin/env node
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const root = process.argv[2] ?? "packages/rove/src/tui-react"

function sources(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry).replaceAll("\\", "/")
    if (statSync(path).isDirectory()) out.push(...sources(path))
    else if (/\.tsx?$/.test(entry)) out.push(path)
  }
  return out
}

const CATCH_ARROW = /\.catch\s*\(.*=>\s*console\.error/
const CATCH_BARE = /\.catch\s*\(\s*console\.error\s*\)/
const CATCH_BLOCK_OPEN = /\bcatch\s*(\([^)]*\))?\s*\{\s*$/
const CATCH_ARROW_BLOCK_OPEN = /\.catch\s*\(.*=>\s*\{\s*$/
const MARKER = /silent-catch-ok/

const GRANDFATHERED = new Set([
  "packages/rove/src/tui-react/context/kv-core.ts",
  "packages/rove/src/tui-react/workspace/host-keybindings.ts",
])

const hits = []
for (const file of sources(root)) {
  const lines = readFileSync(file, "utf8").split("\n")
  lines.forEach((line, i) => {
    const offending = CATCH_ARROW.test(line) || CATCH_BARE.test(line)
    if (!offending && (CATCH_BLOCK_OPEN.test(line) || CATCH_ARROW_BLOCK_OPEN.test(line))) {
      const body = lines[i + 1] ?? ""
      const after = lines[i + 2] ?? ""
      if (body.includes("console.error") && /^\s*\}/.test(after)) {
        const marked = MARKER.test(body) || MARKER.test(line) || MARKER.test(lines[i - 1] ?? "")
        if (!marked) hits.push({ file, line: i + 2 })
        return
      }
    }
    if (!offending) return
    if (MARKER.test(line) || MARKER.test(lines[i - 1] ?? "")) return
    hits.push({ file, line: i + 1 })
  })
}

const live = hits.filter((hit) => !GRANDFATHERED.has(hit.file))
for (const hit of live) {
  console.log(
    `::error file=${hit.file},line=${hit.line}::bare console.error in a catch handler — invisible under the alternate screen. Add the on-screen half (notifyError/notif.notify) alongside it, or mark it '// silent-catch-ok: <reason>'.`,
  )
}
if (live.length > 0) {
  console.log("\nSilent failures are the most-repeated defect class in this tree — see AGENTS.md.")
  process.exit(1)
}
console.log(`no-silent-catch OK — no bare console.error catch handlers under ${root}`)
