#!/usr/bin/env bun

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const DIR = join(ROOT, ".changeset")

function publishablePackages() {
  const names = []
  for (const dir of readdirSync(join(ROOT, "packages"))) {
    const manifest = join(ROOT, "packages", dir, "package.json")
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, "utf8"))
    if (pkg.private === true || typeof pkg.name !== "string") continue
    names.push(pkg.name)
  }
  return names
}

const RENAMED = new Map([
  ["@sma1lboy/rove", "@sma1lboy/rove"],
  ["@sma1lboy/rove-plugin-sdk", "@sma1lboy/rove-plugin-sdk"],
])

function renameHint(pkg, allowed) {
  const canonical = RENAMED.get(pkg)
  if (canonical && allowed.includes(canonical)) {
    return ` — that is the pre-2026-08-13 compatibility alias; use "${canonical}" (it still publishes alongside)`
  }
  return ""
}

const problems = []

function check(file) {
  const path = file.includes("/") ? join(ROOT, file) : join(DIR, file)
  const name = basename(path)
  if (name === "README.md" || !name.endsWith(".md")) return
  if (!existsSync(path)) return
  const source = readFileSync(path, "utf8")

  const fm = /^---\n([\s\S]*?)\n?---/.exec(source)
  if (!fm) {
    problems.push(`${name}: no --- frontmatter block`)
    return
  }
  const body = fm[1]
  if (body.trim() === "") return
  if (/^\s*(packages:|bump:)/m.test(body)) {
    problems.push(`${name}: uses the invalid "packages:/bump:" form — write '"<pkg>": patch' instead`)
    return
  }

  const entries = [...body.matchAll(/^"([^"]+)":\s*(\S+)/gm)]
  if (entries.length === 0) {
    problems.push(`${name}: frontmatter names no package — expected '"<pkg>": patch'`)
    return
  }
  const allowed = publishablePackages()
  for (const [, pkg, bump] of entries) {
    if (!allowed.includes(pkg)) {
      problems.push(
        `${name}: "${pkg}" is not a publishable workspace package${renameHint(pkg, allowed)}` +
          `\n    publishable: ${allowed.join(", ")}`,
      )
    }
    if (!["patch", "minor", "major"].includes(bump.replace(/^["']|["']$/g, ""))) {
      problems.push(`${name}: bump "${bump}" is not patch/minor/major`)
    }
  }
  const text = source.slice(fm[0].length).split("\n")
  let fenced = false
  for (let i = 0; i < text.length; i++) {
    const line = text[i]
    if (/^\s*```/.test(line)) fenced = !fenced
    if (fenced || line.trim() === "") continue
    if (/^#{1,6} /.test(line)) problems.push(`${name}: no headings in a changeset body ("${line.trim()}")`)
    const starts = /^\s*([-*] |\d+\. |#|```|\[|>)/.test(line)
    if (i > 0 && text[i - 1].trim() !== "" && !/^\s*```/.test(text[i - 1]) && !starts)
      problems.push(
        `${name}: soft-wrapped line (keep each paragraph or bullet on one line): "${line.trim().slice(0, 60)}"`,
      )
  }
}

const args = process.argv.slice(2)
const files = args.length > 0 ? args : readdirSync(DIR)
for (const file of files) check(file)

if (problems.length > 0) {
  console.error("changeset check failed:\n")
  for (const p of problems) console.error(`  ${p}`)
  console.error("\nSee docs/RELEASING.md. This same check runs in CI as")
  console.error("test/architecture/package-distribution.test.ts — fixing it after a merge")
  console.error("means main is red for everyone until you do.")
  process.exit(1)
}
