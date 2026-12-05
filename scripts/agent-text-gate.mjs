#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const ROOT_BUDGET_BYTES = 4500
const AGENT_TEXT = [
  "AGENTS.md",
  "CONTEXT.md",
  "CONTRIBUTING.md",
  "docs",
  ".claude/skills",
  ".agents/skills/rove",
  "packages/*/src/**/AGENTS.md",
]
const REPO_DIRS = /^(docs|scripts|packages|\.claude|\.agents|\.github|\.changeset)\//
const NOT_A_PATH = /[<>*{}…$|\s]|\.\.\.|^packages\/[^/]+\/(dist|node_modules|\.dev-|\.cache)/

export function pathRefs(markdown, historical = false) {
  const refs = new Set()
  const prose = markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "")
  for (const m of prose.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) if (!/^[a-z]+:/i.test(m[1])) refs.add(m[1])
  if (historical) return [...refs]
  for (const m of markdown.matchAll(/`([^`\n]+)`/g)) {
    const token = m[1].replace(/[:#]\d.*$/, "").replace(/[.,;]$/, "")
    if (REPO_DIRS.test(token) && !NOT_A_PATH.test(token)) refs.add(`/${token}`)
  }
  return [...refs]
}

export function deadRefs(file, markdown, exists) {
  return pathRefs(markdown, file.startsWith("docs/design/")).filter(
    (ref) => !exists(ref.startsWith("/") ? ref.slice(1) : join(dirname(file), ref)),
  )
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url))
  const ignored = (p) => spawnSync("git", ["check-ignore", "-q", p], { cwd: root }).status === 0
  const files = spawnSync("git", ["ls-files", "--", ...AGENT_TEXT], { cwd: root, encoding: "utf8" })
    .stdout.split("\n")
    .filter((f) => f.endsWith(".md"))
  const errors = []
  const size = statSync(join(root, "AGENTS.md")).size
  if (size > ROOT_BUDGET_BYTES) errors.push(`AGENTS.md is ${size} bytes; the budget is ${ROOT_BUDGET_BYTES}`)
  for (const file of files) {
    const dead = deadRefs(file, readFileSync(join(root, file), "utf8"), (p) => existsSync(join(root, p)) || ignored(p))
    for (const ref of dead) errors.push(`${file}: ${ref} does not exist`)
  }
  for (const e of errors) console.error(e)
  process.exit(errors.length ? 1 : 0)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
