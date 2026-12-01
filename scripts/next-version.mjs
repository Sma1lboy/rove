#!/usr/bin/env node

import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const PACKAGE = "@sma1lboy/rove"
const RANK = { patch: 1, minor: 2, major: 3 }

export function pendingBump(files, pkg = PACKAGE) {
  let best = null
  for (const { text } of files) {
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
    if (!fm) continue
    for (const line of fm[1].split(/\r?\n/)) {
      const m = /^\s*["']?([^"':]+)["']?\s*:\s*["']?(patch|minor|major)["']?\s*$/.exec(line)
      if (m && m[1] === pkg && (best === null || RANK[m[2]] > RANK[best])) best = m[2]
    }
  }
  return best
}

export function bumpVersion(base, bump) {
  const [major, minor, patch] = base.split("-")[0].split(".").map(Number)
  if (bump === "major") return `${major + 1}.0.0`
  if (bump === "minor") return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

export function nextVersion(base, files, n) {
  return `${bumpVersion(base, pendingBump(files) ?? "patch")}-next.${n}`
}

export function nextNotes(version, files, pkg = PACKAGE) {
  const stable = version.split("-")[0]
  const changes = files
    .filter(({ text }) => pendingBump([{ text }], pkg) !== null)
    .map(({ text }) => text.replace(/^---\r?\n[\s\S]*?\r?\n---/, "").trim())
    .filter(Boolean)
    .map((body) => `- ${body.replace(/\r?\n/g, "\n  ")}`)
  return [
    `Preview build of \`main\`, on npm as \`${pkg}@${version}\` (the \`next\` channel). Install it with \`rove update --next\`; \`rove update --stable\` goes back. Its changes ship in the stable release ${stable}.`,
    "",
    "## Changes in this build",
    "",
    ...(changes.length > 0 ? changes : ["No user-facing changes in this build."]),
    "",
  ].join("\n")
}

function main(argv) {
  const opt = (name) => {
    const i = argv.indexOf(name)
    return i === -1 ? undefined : argv[i + 1]
  }
  const notesFor = opt("--notes")
  const n = argv[0]
  if (!notesFor && !/^\d+$/.test(n ?? "")) {
    console.error("usage: next-version.mjs <N> [--changeset-dir <dir>] [--base <x.y.z>] | --notes <version>")
    process.exit(2)
  }
  const dir = opt("--changeset-dir") ?? ".changeset"
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }))
  if (notesFor) return process.stdout.write(nextNotes(notesFor, files))
  const base = opt("--base") ?? JSON.parse(readFileSync("packages/rove/package.json", "utf8")).version
  console.log(nextVersion(base, files, n))
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))
